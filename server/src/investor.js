import { z } from 'zod';
import { pool, privilegedPool, tenantTransaction } from './db.js';
import { requireWorkspaceMember } from './auth.js';
import { digest, token } from './security.js';
import { analyticsPdf, analyticsWorkbook } from './reports.js';

const uuid = z.uuid();
const scopes = z.array(z.enum(['profile', 'financials', 'compliance', 'documents', 'analytics', 'impact'])).min(1).max(6);
const adminRoles = ['owner', 'admin'];

function isAdmin(request) {
  return adminRoles.includes(request.tenant.role);
}

async function audit(client, request, action, entity, id, details = {}) {
  await client.query(
    `INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata)
     VALUES($1,$2,$3,$4,$5,$6)`,
    [request.tenant.id, request.user.id, action, entity, id, details]
  );
}

async function accessibleWorkspace(request, workspaceId) {
  return tenantTransaction(request.tenant.id, request.user.id, async client => {
    const { rows } = await client.query(
      `SELECT w.*,a.access_role,a.scopes AS access_scopes
       FROM investor_workspaces w
       LEFT JOIN investor_workspace_access a ON a.workspace_id=w.id
         AND a.revoked_at IS NULL
         AND (a.expires_at IS NULL OR a.expires_at>now())
         AND (a.investor_user_id=$3 OR lower(a.email)=lower($4))
       WHERE w.id=$1 AND w.organisation_id=$2 AND w.status<>'revoked'
         AND ($5::boolean OR a.id IS NOT NULL)
       ORDER BY a.id NULLS LAST LIMIT 1`,
      [workspaceId, request.tenant.id, request.user.id, request.user.email, isAdmin(request)]
    );
    return rows[0];
  });
}

async function investorHasAnyWorkspace(request) {
  const { rows } = await pool.query(
    `SELECT 1 FROM investor_workspace_access a JOIN investor_workspaces w ON w.id=a.workspace_id
     WHERE w.organisation_id=$1 AND a.revoked_at IS NULL
       AND (a.expires_at IS NULL OR a.expires_at>now())
       AND (a.investor_user_id=$2 OR lower(a.email)=lower($3)) LIMIT 1`,
    [request.tenant.id, request.user.id, request.user.email]
  );
  return rows.length > 0;
}

export async function getOrgAnalytics(orgId) {
  const { rows: [row] } = await pool.query(
    `SELECT
      (SELECT count(*)::int FROM programmes WHERE organisation_id=$1) AS programmes,
      (SELECT count(*)::int FROM applications WHERE organisation_id=$1) AS applications,
      (SELECT count(*)::int FROM applications WHERE organisation_id=$1 AND status='enrolled') AS enrolled,
      (SELECT count(*)::int FROM tasks WHERE organisation_id=$1 AND status='completed') AS completed_tasks,
      (SELECT count(*)::int FROM tasks WHERE organisation_id=$1) AS total_tasks,
      (SELECT count(*)::int FROM mentor_sessions WHERE organisation_id=$1) AS sessions,
      (SELECT COALESCE(sum(revenue_cents),0)::bigint FROM monthly_returns WHERE organisation_id=$1) AS revenue_cents,
      (SELECT COALESCE(sum(expenses_cents),0)::bigint FROM monthly_returns WHERE organisation_id=$1) AS expenses_cents,
      (SELECT COALESCE(sum(jobs),0)::int FROM monthly_returns WHERE organisation_id=$1) AS jobs,
      (SELECT COALESCE(sum(amount_cents),0)::bigint FROM ledger_entries WHERE organisation_id=$1) AS approved_cents,
      (SELECT count(*)::int FROM private_documents WHERE organisation_id=$1 AND scan_status='clean') AS clean_documents,
      (SELECT count(*)::int FROM private_documents WHERE organisation_id=$1 AND scan_status IN ('quarantined','infected')) AS quarantined_documents`,
    [orgId]
  );
  const statuses = await pool.query(
    'SELECT status,count(*)::int AS count FROM applications WHERE organisation_id=$1 GROUP BY status ORDER BY status',
    [orgId]
  );
  const trend = await pool.query(
    `SELECT to_char(period,'YYYY-MM') AS period,revenue_cents,expenses_cents,jobs
     FROM monthly_returns WHERE organisation_id=$1 ORDER BY period DESC LIMIT 12`,
    [orgId]
  );
  const totalTasks = Number(row.total_tasks || 0);
  return {
    ...row,
    revenueCents: String(row.revenue_cents),
    expensesCents: String(row.expenses_cents),
    netCents: String(BigInt(row.revenue_cents || 0) - BigInt(row.expenses_cents || 0)),
    approvedCents: String(row.approved_cents),
    taskCompletionRate: totalTasks ? Math.round(Number(row.completed_tasks || 0) * 100 / totalTasks) : 0,
    applicationStatuses: statuses.rows,
    monthlyTrend: trend.rows.reverse()
  };
}

async function organisation(request) {
  const { rows } = await pool.query('SELECT id,name,brand_name FROM organisations WHERE id=$1', [request.tenant.id]);
  return rows[0];
}

export async function investorRoutes(app) {
  app.get('/organisations/:orgId/investor/analytics', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    if (!isAdmin(request) && request.tenant.role !== 'investor') return reply.code(403).send({ error: 'Investor access required' });
    if (request.tenant.role === 'investor' && !(await investorHasAnyWorkspace(request))) {
      return reply.code(403).send({ error: 'No active investor workspace grant' });
    }
    return { analytics: await getOrgAnalytics(request.tenant.id), scope: isAdmin(request) ? 'organisation' : 'granted-workspaces' };
  });

  app.get('/organisations/:orgId/investor/reports/:format', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    if (!isAdmin(request) && request.tenant.role !== 'investor') return reply.code(403).send({ error: 'Investor access required' });
    if (request.tenant.role === 'investor' && !(await investorHasAnyWorkspace(request))) {
      return reply.code(403).send({ error: 'No active investor workspace grant' });
    }
    const format = z.enum(['pdf', 'xlsx']).parse(request.params.format);
    const org = await organisation(request);
    const analytics = await getOrgAnalytics(request.tenant.id);
    if (format === 'pdf') {
      const buffer = await analyticsPdf({ organisation: org, analytics, generatedBy: request.user.email });
      return reply.header('Content-Type', 'application/pdf')
        .header('Content-Disposition', 'attachment; filename="institutional-analytics.pdf"').send(buffer);
    }
    const buffer = await analyticsWorkbook({ organisation: org, analytics });
    return reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', 'attachment; filename="institutional-analytics.xlsx"').send(buffer);
  });

  app.get('/organisations/:orgId/investor/workspaces', { preHandler: requireWorkspaceMember }, async request => {
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT DISTINCT w.*,a.access_role
         FROM investor_workspaces w
         LEFT JOIN investor_workspace_access a ON a.workspace_id=w.id
           AND a.revoked_at IS NULL AND (a.expires_at IS NULL OR a.expires_at>now())
           AND (a.investor_user_id=$2 OR lower(a.email)=lower($3))
         WHERE w.organisation_id=$1 AND w.status<>'revoked' AND ($4::boolean OR a.id IS NOT NULL)
         ORDER BY w.created_at DESC`,
        [request.tenant.id, request.user.id, request.user.email, isAdmin(request)]
      );
      return rows;
    });
    return { data };
  });

  app.post('/organisations/:orgId/investor/workspaces', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const data = z.object({
      name: z.string().trim().min(2).max(200),
      programmeId: uuid.optional(),
      beneficiaryId: uuid.optional()
    }).parse(request.body);
    const created = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO investor_workspaces(organisation_id,programme_id,beneficiary_id,name,created_by)
         VALUES($1,$2,$3,$4,$5) RETURNING *`,
        [request.tenant.id, data.programmeId || null, data.beneficiaryId || null, data.name, request.user.id]
      );
      await audit(client, request, 'investor.workspace_created', 'investor_workspace', rows[0].id);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.post('/organisations/:orgId/investor/workspaces/:id/access', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const workspace = await accessibleWorkspace(request, uuid.parse(request.params.id));
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });
    const data = z.object({
      email: z.email().max(254),
      accessRole: z.enum(['lead', 'analyst', 'viewer']).default('viewer'),
      scopes: scopes.default(['profile', 'analytics']),
      expiresAt: z.iso.datetime().optional()
    }).parse(request.body);
    const { rows: users } = await pool.query('SELECT id FROM users WHERE lower(email)=lower($1)', [data.email]);
    const access = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO investor_workspace_access(workspace_id,investor_user_id,email,access_role,scopes,expires_at,invited_by)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT(workspace_id,email) DO UPDATE SET investor_user_id=EXCLUDED.investor_user_id,
           access_role=EXCLUDED.access_role,scopes=EXCLUDED.scopes,expires_at=EXCLUDED.expires_at,revoked_at=NULL
         RETURNING *`,
        [workspace.id, users[0]?.id || null, data.email.toLowerCase(), data.accessRole, data.scopes, data.expiresAt || null, request.user.id]
      );
      await audit(client, request, 'investor.workspace_access_granted', 'investor_workspace', workspace.id, { email: data.email, scopes: data.scopes });
      return rows[0];
    });
    return reply.code(201).send(access);
  });

  app.get('/organisations/:orgId/investor/workspaces/:id/due-diligence', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const workspace = await accessibleWorkspace(request, uuid.parse(request.params.id));
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT i.*,d.filename,d.mime_type,d.scan_status
         FROM due_diligence_items i LEFT JOIN private_documents d ON d.id=i.document_id
         WHERE i.workspace_id=$1 ORDER BY i.created_at DESC`,
        [workspace.id]
      );
      return rows;
    });
    return { workspace, data };
  });

  app.post('/organisations/:orgId/investor/workspaces/:id/due-diligence', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const workspace = await accessibleWorkspace(request, uuid.parse(request.params.id));
    if (!workspace) return reply.code(404).send({ error: 'Workspace not found' });
    const data = z.object({
      category: z.string().trim().min(2).max(80),
      title: z.string().trim().min(2).max(200),
      documentId: uuid.optional(),
      notes: z.string().max(5000).default('')
    }).parse(request.body);
    const item = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO due_diligence_items(workspace_id,document_id,category,title,status,notes,requested_by)
         VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [workspace.id, data.documentId || null, data.category, data.title, data.documentId ? 'uploaded' : 'requested', data.notes, request.user.id]
      );
      await audit(client, request, 'due_diligence.item_created', 'due_diligence_item', rows[0].id);
      return rows[0];
    });
    return reply.code(201).send(item);
  });

  app.patch('/organisations/:orgId/investor/due-diligence/:itemId', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const itemId = uuid.parse(request.params.itemId);
    const data = z.object({
      status: z.enum(['requested', 'uploaded', 'under_review', 'approved', 'rejected']),
      notes: z.string().max(5000).optional(),
      documentId: uuid.nullable().optional()
    }).parse(request.body);
    const result = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows: items } = await client.query(
        `SELECT i.*,w.organisation_id FROM due_diligence_items i JOIN investor_workspaces w ON w.id=i.workspace_id WHERE i.id=$1`,
        [itemId]
      );
      const item = items[0];
      if (!item || item.organisation_id !== request.tenant.id) return null;
      const workspace = await accessibleWorkspace(request, item.workspace_id);
      if (!workspace) return null;
      if (data.status === 'approved' && item.document_id) {
        const { rows: docs } = await client.query('SELECT scan_status FROM private_documents WHERE id=$1 AND organisation_id=$2', [item.document_id, request.tenant.id]);
        if (docs[0]?.scan_status !== 'clean') return { error: 'Only clean scanned documents can be approved' };
      }
      const { rows } = await client.query(
        `UPDATE due_diligence_items SET status=$2,notes=COALESCE($3,notes),document_id=COALESCE($4,document_id),
           reviewed_by=CASE WHEN $2 IN ('approved','rejected') THEN $5 ELSE reviewed_by END,
           reviewed_at=CASE WHEN $2 IN ('approved','rejected') THEN now() ELSE reviewed_at END,updated_at=now()
         WHERE id=$1 RETURNING *`,
        [itemId, data.status, data.notes ?? null, data.documentId ?? null, request.user.id]
      );
      await audit(client, request, 'due_diligence.status_changed', 'due_diligence_item', itemId, { status: data.status });
      return rows[0];
    });
    if (result?.error) return reply.code(409).send({ error: result.error });
    if (!result) return reply.code(404).send({ error: 'Due diligence item not found' });
    return result;
  });

  app.get('/organisations/:orgId/passports', { preHandler: requireWorkspaceMember }, async request => {
    const beneficiaryOnly = request.tenant.role === 'beneficiary';
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT * FROM growth_passports WHERE organisation_id=$1 AND ($2::boolean OR beneficiary_id=$3 OR $4::boolean)
         ORDER BY updated_at DESC`,
        [request.tenant.id, isAdmin(request), request.user.id, request.tenant.role === 'investor']
      );
      return rows;
    });
    return { data };
  });

  app.post('/organisations/:orgId/passports', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const data = z.object({
      beneficiaryId: uuid.optional(),
      programmeId: uuid.optional(),
      businessName: z.string().trim().min(2).max(200),
      sector: z.string().trim().max(120).default(''),
      province: z.string().trim().max(120).default(''),
      summary: z.string().max(10000).default(''),
      employees: z.number().int().min(0).default(0),
      annualRevenueCents: z.number().int().min(0).default(0),
      fundingSoughtCents: z.number().int().min(0).default(0),
      impact: z.record(z.string(), z.unknown()).default({})
    }).parse(request.body);
    const beneficiaryId = request.tenant.role === 'beneficiary' ? request.user.id : data.beneficiaryId;
    if (!beneficiaryId) return reply.code(400).send({ error: 'beneficiaryId is required' });
    if (!isAdmin(request) && beneficiaryId !== request.user.id) return reply.code(403).send({ error: 'Passport owner access required' });
    const created = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const version = await client.query(
        `SELECT COALESCE(max(version),0)+1 AS next FROM growth_passports
         WHERE organisation_id=$1 AND beneficiary_id=$2 AND programme_id IS NOT DISTINCT FROM $3`,
        [request.tenant.id, beneficiaryId, data.programmeId || null]
      );
      const { rows } = await client.query(
        `INSERT INTO growth_passports(
          organisation_id,beneficiary_id,programme_id,version,business_name,sector,province,summary,
          employees,annual_revenue_cents,funding_sought_cents,impact,created_by
        ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [request.tenant.id, beneficiaryId, data.programmeId || null, version.rows[0].next, data.businessName, data.sector,
          data.province, data.summary, data.employees, data.annualRevenueCents, data.fundingSoughtCents, data.impact, request.user.id]
      );
      await audit(client, request, 'growth_passport.created', 'growth_passport', rows[0].id);
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.patch('/organisations/:orgId/passports/:id', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const data = z.object({ status: z.enum(['draft', 'published', 'archived']) }).parse(request.body);
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE growth_passports SET status=$3,published_at=CASE WHEN $3='published' THEN now() ELSE published_at END,updated_at=now()
         WHERE id=$1 AND organisation_id=$2 AND ($4::boolean OR beneficiary_id=$5) RETURNING *`,
        [id, request.tenant.id, data.status, isAdmin(request), request.user.id]
      );
      if (rows[0]) await audit(client, request, 'growth_passport.status_changed', 'growth_passport', id, data);
      return rows[0];
    });
    if (!updated) return reply.code(404).send({ error: 'Passport not found' });
    return updated;
  });

  app.post('/organisations/:orgId/passports/:id/shares', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const data = z.object({
      recipientEmail: z.email().max(254),
      scopes,
      expiresInDays: z.number().int().min(1).max(90).default(30)
    }).parse(request.body);
    const raw = token();
    const share = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows: passports } = await client.query(
        'SELECT id,beneficiary_id,status FROM growth_passports WHERE id=$1 AND organisation_id=$2',
        [id, request.tenant.id]
      );
      const passport = passports[0];
      if (!passport || (!isAdmin(request) && passport.beneficiary_id !== request.user.id)) return null;
      if (passport.status !== 'published') return { error: 'Publish the Growth Passport before sharing it' };
      const { rows } = await client.query(
        `INSERT INTO passport_shares(passport_id,recipient_email,token_hash,scopes,expires_at,created_by)
         VALUES($1,$2,$3,$4,now()+($5||' days')::interval,$6) RETURNING id,passport_id,recipient_email,scopes,expires_at,created_at`,
        [id, data.recipientEmail.toLowerCase(), digest(raw), data.scopes, String(data.expiresInDays), request.user.id]
      );
      await audit(client, request, 'growth_passport.shared', 'growth_passport', id, { scopes: data.scopes, recipient: data.recipientEmail });
      return { ...rows[0], shareToken: raw, publicPath: `/shared-passport/${raw}` };
    });
    if (share?.error) return reply.code(409).send({ error: share.error });
    if (!share) return reply.code(404).send({ error: 'Passport not found' });
    return reply.code(201).send(share);
  });

  app.get('/organisations/:orgId/passports/:id/shares', { preHandler: requireWorkspaceMember }, async request => {
    const id = uuid.parse(request.params.id);
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT s.id,s.recipient_email,s.scopes,s.expires_at,s.revoked_at,s.last_accessed_at,s.access_count,s.created_at
         FROM passport_shares s JOIN growth_passports p ON p.id=s.passport_id
         WHERE s.passport_id=$1 AND p.organisation_id=$2 AND ($3::boolean OR p.beneficiary_id=$4)
         ORDER BY s.created_at DESC`,
        [id, request.tenant.id, isAdmin(request), request.user.id]
      );
      return rows;
    });
    return { data };
  });

  app.delete('/organisations/:orgId/passports/:id/shares/:shareId', { preHandler: requireWorkspaceMember }, async (request, reply) => {
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE passport_shares s SET revoked_at=now() FROM growth_passports p
         WHERE s.id=$1 AND s.passport_id=$2 AND p.id=s.passport_id AND p.organisation_id=$3
           AND ($4::boolean OR p.beneficiary_id=$5) RETURNING s.id`,
        [uuid.parse(request.params.shareId), uuid.parse(request.params.id), request.tenant.id, isAdmin(request), request.user.id]
      );
      if (rows[0]) await audit(client, request, 'growth_passport.share_revoked', 'passport_share', rows[0].id);
      return rows[0];
    });
    if (!updated) return reply.code(404).send({ error: 'Share not found' });
    return { ok: true };
  });

  app.get('/public/passport/:shareToken', async (request, reply) => {
    const shareToken = z.string().min(30).parse(request.params.shareToken);
    const { rows } = await privilegedPool.query(
      `SELECT s.*,p.organisation_id FROM passport_shares s JOIN growth_passports p ON p.id=s.passport_id
       WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND p.status='published'`,
      [digest(shareToken)]
    );
    const share = rows[0];
    if (!share) return reply.code(404).send({ error: 'Share link is invalid, expired or revoked' });
    const result = await tenantTransaction(share.organisation_id, share.recipient_user_id || share.created_by, async client => {
      const passport = (await client.query('SELECT * FROM growth_passports WHERE id=$1 AND organisation_id=$2', [share.passport_id, share.organisation_id])).rows[0];
      if (!passport) return null;
      const output = { businessName: passport.business_name, version: passport.version, sharedScopes: share.scopes };
      if (share.scopes.includes('profile')) {
        output.profile = { sector: passport.sector, province: passport.province, summary: passport.summary, employees: passport.employees };
      }
      if (share.scopes.includes('financials')) {
        const returns = await client.query(
          `SELECT COALESCE(sum(revenue_cents),0)::bigint AS revenue_cents,COALESCE(sum(expenses_cents),0)::bigint AS expenses_cents,
             COALESCE(sum(jobs),0)::int AS jobs,count(*)::int AS periods
           FROM monthly_returns WHERE organisation_id=$1 AND user_id=$2`,
          [share.organisation_id, passport.beneficiary_id]
        );
        output.financials = { passportRevenueCents: String(passport.annual_revenue_cents), fundingSoughtCents: String(passport.funding_sought_cents), returns: returns.rows[0] };
      }
      if (share.scopes.includes('compliance')) {
        const docs = await client.query(
          `SELECT scan_status,count(*)::int AS count FROM private_documents WHERE organisation_id=$1 AND owner_id=$2 GROUP BY scan_status`,
          [share.organisation_id, passport.beneficiary_id]
        );
        output.compliance = { documentStatuses: docs.rows };
      }
      if (share.scopes.includes('documents')) {
        const docs = await client.query(
          `SELECT id,filename,mime_type,size_bytes,category,created_at FROM private_documents
           WHERE organisation_id=$1 AND owner_id=$2 AND scan_status='clean' ORDER BY created_at DESC LIMIT 50`,
          [share.organisation_id, passport.beneficiary_id]
        );
        output.documents = docs.rows;
      }
      if (share.scopes.includes('analytics')) {
        const tasks = await client.query(
          `SELECT count(*)::int AS total,count(*) FILTER (WHERE status='completed')::int AS completed FROM tasks WHERE organisation_id=$1 AND assignee_id=$2`,
          [share.organisation_id, passport.beneficiary_id]
        );
        output.analytics = tasks.rows[0];
      }
      if (share.scopes.includes('impact')) output.impact = passport.impact;
      await client.query('UPDATE passport_shares SET access_count=access_count+1,last_accessed_at=now() WHERE id=$1', [share.id]);
      return output;
    });
    if (!result) return reply.code(404).send({ error: 'Passport not found' });
    return result;
  });
}
