import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { pool, privilegedPool, tenantTransaction } from './db.js';
import { requireTenant, requireWorkspaceMember } from './auth.js';
import { requirePlatformAdmin } from './platform-admin.js';
import { invoicePdf } from './reports.js';

const uuid = z.uuid();
const adminRoles = ['owner', 'admin'];
const onboardingDefinitions = [
  ['verify-organisation', 'Verify organisation profile', 'Confirm legal name, contact details and programme mandate.'],
  ['add-team', 'Invite your team', 'Add administrators, mentors and beneficiaries with least-privilege roles.'],
  ['brand-workspace', 'Apply organisation branding', 'Set your public brand name, colours, logo and support contact.'],
  ['create-programme', 'Create your first programme', 'Publish a programme with a budget and measurable outcomes.'],
  ['configure-billing', 'Review subscription and billing', 'Select a plan and confirm the billing email for invoices.'],
  ['invite-investors', 'Invite an investor reviewer', 'Create a due-diligence workspace and grant scoped access.']
];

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

async function createInvoice(client, organisationId, subscription, plan, billingEmail) {
  const number = `INV-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const tax = Math.round(Number(plan.price_cents) * 0.15);
  const { rows } = await client.query(
    `INSERT INTO invoices(organisation_id,subscription_id,number,status,subtotal_cents,tax_cents,total_cents,billing_email)
     VALUES($1,$2,$3,'open',$4,$5,$6,$7) RETURNING *`,
    [organisationId, subscription.id, number, plan.price_cents, tax, Number(plan.price_cents) + tax, billingEmail || null]
  );
  await client.query(
    'INSERT INTO invoice_items(invoice_id,description,quantity,unit_amount_cents,amount_cents) VALUES($1,$2,1,$3,$3)',
    [rows[0].id, `${plan.name} subscription (${plan.billing_interval})`, plan.price_cents]
  );
  return rows[0];
}

export async function commercialRoutes(app) {
  app.get('/subscription-plans', { preHandler: requireTenant }, async () => {
    const { rows } = await pool.query('SELECT * FROM subscription_plans WHERE active=true ORDER BY price_cents');
    return { data: rows };
  });

  // Branding is display-only data the portal fetches for every signed-in
  // member (including investor/government stakeholders), so read access uses
  // workspace membership rather than the stakeholder-restricted tenant guard.
  app.get('/organisations/:orgId/branding', { preHandler: requireWorkspaceMember }, async request => {
    const { rows } = await pool.query(
      `SELECT id,name,brand_name,logo_url,primary_color,accent_color,support_email,website_url
       FROM organisations WHERE id=$1`,
      [request.tenant.id]
    );
    return rows[0];
  });

  app.patch('/organisations/:orgId/branding', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const data = z.object({
      brandName: z.string().trim().min(2).max(200).optional(),
      logoUrl: z.string().trim().max(1000).optional(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      supportEmail: z.email().max(254).optional().or(z.literal('')),
      websiteUrl: z.string().trim().max(1000).optional()
    }).parse(request.body);
    const { rows } = await pool.query(
      `UPDATE organisations SET brand_name=COALESCE($2,brand_name),logo_url=COALESCE($3,logo_url),
        primary_color=COALESCE($4,primary_color),accent_color=COALESCE($5,accent_color),
        support_email=COALESCE(NULLIF($6,''),support_email),website_url=COALESCE($7,website_url)
       WHERE id=$1 RETURNING id,name,brand_name,logo_url,primary_color,accent_color,support_email,website_url`,
      [request.tenant.id, data.brandName ?? null, data.logoUrl ?? null, data.primaryColor ?? null, data.accentColor ?? null,
        data.supportEmail ?? null, data.websiteUrl ?? null]
    );
    return rows[0];
  });

  app.get('/organisations/:orgId/subscription', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const result = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT s.*,p.code AS plan_code,p.name AS plan_name,p.price_cents,p.billing_interval,p.features
         FROM organisation_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id
         WHERE s.organisation_id=$1 ORDER BY s.created_at DESC LIMIT 1`,
        [request.tenant.id]
      );
      return rows[0];
    });
    return result || null;
  });

  app.post('/organisations/:orgId/subscription', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const data = z.object({ planCode: z.string().min(2).max(60), billingEmail: z.email().optional() }).parse(request.body);
    const result = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const plan = (await client.query('SELECT * FROM subscription_plans WHERE code=$1 AND active=true', [data.planCode])).rows[0];
      if (!plan) return null;
      await client.query(
        `UPDATE organisation_subscriptions SET status='cancelled',updated_at=now()
         WHERE organisation_id=$1 AND status IN ('trialing','active','past_due')`,
        [request.tenant.id]
      );
      const status = plan.trial_days > 0 ? 'trialing' : 'active';
      const days = plan.trial_days > 0 ? plan.trial_days : plan.billing_interval === 'year' ? 365 : 30;
      const subscription = (await client.query(
        `INSERT INTO organisation_subscriptions(organisation_id,plan_id,status,current_period_start,current_period_end)
         VALUES($1,$2,$3,now(),now()+($4||' days')::interval) RETURNING *`,
        [request.tenant.id, plan.id, status, String(days)]
      )).rows[0];
      const invoice = Number(plan.price_cents) > 0 ? await createInvoice(client, request.tenant.id, subscription, plan, data.billingEmail || request.user.email) : null;
      await audit(client, request, 'subscription.changed', 'subscription', subscription.id, { plan: plan.code, status });
      return { subscription, invoice };
    });
    if (!result) return reply.code(404).send({ error: 'Subscription plan not found' });
    return reply.code(201).send(result);
  });

  app.patch('/organisations/:orgId/subscription/:id', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const data = z.object({ cancelAtPeriodEnd: z.boolean() }).parse(request.body);
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE organisation_subscriptions SET cancel_at_period_end=$3,
           status=CASE WHEN $3=false AND status='cancelled' THEN 'active' ELSE status END,updated_at=now()
         WHERE id=$1 AND organisation_id=$2 RETURNING *`,
        [uuid.parse(request.params.id), request.tenant.id, data.cancelAtPeriodEnd]
      );
      if (rows[0]) await audit(client, request, 'subscription.cancellation_changed', 'subscription', rows[0].id, data);
      return rows[0];
    });
    if (!updated) return reply.code(404).send({ error: 'Subscription not found' });
    return updated;
  });

  app.get('/organisations/:orgId/invoices', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query('SELECT * FROM invoices WHERE organisation_id=$1 ORDER BY issued_at DESC LIMIT 100', [request.tenant.id]);
      return rows;
    });
    return { data };
  });

  app.post('/organisations/:orgId/invoices/:id/record-payment', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE invoices SET status='paid',paid_at=now() WHERE id=$1 AND organisation_id=$2 AND status='open' RETURNING *`,
        [uuid.parse(request.params.id), request.tenant.id]
      );
      if (rows[0]) await audit(client, request, 'invoice.manual_payment_recorded', 'invoice', rows[0].id);
      return rows[0];
    });
    if (!updated) return reply.code(404).send({ error: 'Open invoice not found' });
    return updated;
  });

  app.get('/organisations/:orgId/invoices/:id.pdf', { preHandler: requireTenant }, async (request, reply) => {
    if (!isAdmin(request)) return reply.code(403).send({ error: 'Administrator access required' });
    const invoiceData = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const invoice = (await client.query('SELECT * FROM invoices WHERE id=$1 AND organisation_id=$2', [uuid.parse(request.params.id), request.tenant.id])).rows[0];
      if (!invoice) return null;
      const items = await client.query('SELECT * FROM invoice_items WHERE invoice_id=$1', [invoice.id]);
      const org = await pool.query('SELECT name,brand_name FROM organisations WHERE id=$1', [request.tenant.id]);
      return { invoice, items: items.rows, organisation: org.rows[0] };
    });
    if (!invoiceData) return reply.code(404).send({ error: 'Invoice not found' });
    const buffer = await invoicePdf(invoiceData);
    return reply.header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${invoiceData.invoice.number}.pdf"`).send(buffer);
  });

  app.post('/billing/webhook', async (request, reply) => {
    const secret = process.env.BILLING_WEBHOOK_SECRET;
    if (!secret) return reply.code(503).send({ error: 'Billing webhook is not configured' });
    const signature = request.headers['x-billing-signature'];
    const raw = JSON.stringify(request.body || {});
    const expected = createHmac('sha256', secret).update(raw).digest('hex');
    if (!signature || signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
      return reply.code(401).send({ error: 'Invalid webhook signature' });
    }
    const event = z.object({
      provider: z.string().min(2).max(80),
      externalEventId: z.string().min(3).max(200),
      eventType: z.string().min(2).max(120),
      invoiceId: uuid.optional(),
      externalInvoiceId: z.string().max(200).optional()
    }).parse(request.body);
    const result = await privilegedPool.query(
      `INSERT INTO payment_events(organisation_id,invoice_id,provider,external_event_id,event_type,payload,processed_at)
       SELECT i.organisation_id,i.id,$1,$2,$3,$4,now() FROM invoices i
       WHERE ($5::uuid IS NOT NULL AND i.id=$5) OR ($6::text IS NOT NULL AND i.external_invoice_id=$6)
       ON CONFLICT(provider,external_event_id) DO NOTHING RETURNING invoice_id`,
      [event.provider, event.externalEventId, event.eventType, request.body, event.invoiceId || null, event.externalInvoiceId || null]
    );
    if (result.rows[0] && ['invoice.paid', 'payment.succeeded', 'paid'].includes(event.eventType)) {
      await privilegedPool.query(`UPDATE invoices SET status='paid',paid_at=now() WHERE id=$1 AND status<>'paid'`, [result.rows[0].invoice_id]);
    }
    return { received: true, duplicate: result.rowCount === 0 };
  });

  app.get('/organisations/:orgId/onboarding', { preHandler: requireTenant }, async request => {
    const tasks = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      for (const [key, title, description] of onboardingDefinitions) {
        await client.query(
          `INSERT INTO onboarding_tasks(organisation_id,task_key,title,description) VALUES($1,$2,$3,$4)
           ON CONFLICT(organisation_id,task_key) DO NOTHING`,
          [request.tenant.id, key, title, description]
        );
      }
      const { rows } = await client.query('SELECT * FROM onboarding_tasks WHERE organisation_id=$1 ORDER BY created_at', [request.tenant.id]);
      return rows;
    });
    const completed = tasks.filter(task => task.status === 'completed').length;
    return { data: tasks, progress: tasks.length ? Math.round(completed * 100 / tasks.length) : 0 };
  });

  app.patch('/organisations/:orgId/onboarding/:taskKey', { preHandler: requireTenant }, async (request, reply) => {
    const data = z.object({ status: z.enum(['pending', 'completed', 'skipped']) }).parse(request.body);
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE onboarding_tasks SET status=$3,completed_by=CASE WHEN $3='completed' THEN $4 ELSE NULL END,
           completed_at=CASE WHEN $3='completed' THEN now() ELSE NULL END
         WHERE organisation_id=$1 AND task_key=$2 RETURNING *`,
        [request.tenant.id, request.params.taskKey, data.status, request.user.id]
      );
      if (rows[0]) await audit(client, request, 'onboarding.task_changed', 'onboarding_task', rows[0].id, data);
      return rows[0];
    });
    if (!updated) return reply.code(404).send({ error: 'Onboarding task not found' });
    return updated;
  });

  app.get('/organisations/:orgId/support', { preHandler: requireTenant }, async request => {
    const admin = isAdmin(request);
    const tickets = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT * FROM support_tickets WHERE organisation_id=$1 AND ($2::boolean OR requester_id=$3)
         ORDER BY updated_at DESC LIMIT 100`,
        [request.tenant.id, admin, request.user.id]
      );
      return rows;
    });
    return { data: tickets };
  });

  app.post('/organisations/:orgId/support', { preHandler: requireTenant }, async (request, reply) => {
    const data = z.object({
      subject: z.string().trim().min(3).max(200),
      category: z.enum(['general', 'billing', 'technical', 'privacy', 'onboarding', 'investor']).default('general'),
      priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
      message: z.string().trim().min(1).max(10000)
    }).parse(request.body);
    const ticket = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO support_tickets(organisation_id,requester_id,subject,category,priority)
         VALUES($1,$2,$3,$4,$5) RETURNING *`,
        [request.tenant.id, request.user.id, data.subject, data.category, data.priority]
      );
      await client.query('INSERT INTO support_messages(ticket_id,author_id,body) VALUES($1,$2,$3)', [rows[0].id, request.user.id, data.message]);
      await audit(client, request, 'support.ticket_created', 'support_ticket', rows[0].id, { category: data.category });
      return rows[0];
    });
    return reply.code(201).send(ticket);
  });

  app.get('/organisations/:orgId/support/:id/messages', { preHandler: requireTenant }, async (request, reply) => {
    const ticketId = uuid.parse(request.params.id);
    const messages = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const ticket = (await client.query(
        'SELECT id FROM support_tickets WHERE id=$1 AND organisation_id=$2 AND ($3::boolean OR requester_id=$4)',
        [ticketId, request.tenant.id, isAdmin(request), request.user.id]
      )).rows[0];
      if (!ticket) return null;
      const { rows } = await client.query(
        'SELECT * FROM support_messages WHERE ticket_id=$1 AND ($2::boolean OR internal=false) ORDER BY created_at',
        [ticketId, isAdmin(request)]
      );
      return rows;
    });
    if (!messages) return reply.code(404).send({ error: 'Support ticket not found' });
    return { data: messages };
  });

  app.post('/organisations/:orgId/support/:id/messages', { preHandler: requireTenant }, async (request, reply) => {
    const data = z.object({ body: z.string().trim().min(1).max(10000), status: z.enum(['open', 'pending', 'resolved', 'closed']).optional() }).parse(request.body);
    const message = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const ticket = (await client.query(
        'SELECT id FROM support_tickets WHERE id=$1 AND organisation_id=$2 AND ($3::boolean OR requester_id=$4)',
        [uuid.parse(request.params.id), request.tenant.id, isAdmin(request), request.user.id]
      )).rows[0];
      if (!ticket) return null;
      const { rows } = await client.query('INSERT INTO support_messages(ticket_id,author_id,body) VALUES($1,$2,$3) RETURNING *', [ticket.id, request.user.id, data.body]);
      if (data.status && isAdmin(request)) {
        await client.query('UPDATE support_tickets SET status=$2,updated_at=now(),closed_at=CASE WHEN $2 IN (\'resolved\',\'closed\') THEN now() ELSE closed_at END WHERE id=$1', [ticket.id, data.status]);
      }
      return rows[0];
    });
    if (!message) return reply.code(404).send({ error: 'Support ticket not found' });
    return reply.code(201).send(message);
  });

  app.get('/platform-admin/commercial', { preHandler: requirePlatformAdmin }, async () => {
    const { rows: [metrics] } = await privilegedPool.query(
      `SELECT
        (SELECT count(*)::int FROM organisations) AS organisations,
        (SELECT count(*)::int FROM organisations WHERE status='active') AS active_organisations,
        (SELECT count(*)::int FROM organisation_subscriptions WHERE status IN ('trialing','active')) AS active_subscriptions,
        (SELECT COALESCE(sum(CASE WHEN p.billing_interval='year' THEN p.price_cents/12 ELSE p.price_cents END),0)::bigint
           FROM organisation_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.status='active') AS mrr_cents,
        (SELECT COALESCE(sum(total_cents),0)::bigint FROM invoices WHERE status='paid') AS collected_cents,
        (SELECT COALESCE(sum(total_cents),0)::bigint FROM invoices WHERE status='open') AS outstanding_cents,
        (SELECT count(*)::int FROM support_tickets WHERE status IN ('open','pending')) AS open_support_tickets,
        (SELECT count(*)::int FROM privacy_requests WHERE status IN ('submitted','in_review')) AS open_privacy_requests,
        (SELECT count(*)::int FROM private_documents WHERE scan_status IN ('quarantined','infected')) AS quarantined_documents`
    );
    const plans = await privilegedPool.query(
      `SELECT p.code,p.name,count(s.id)::int AS subscriptions
       FROM subscription_plans p LEFT JOIN organisation_subscriptions s ON s.plan_id=p.id AND s.status IN ('trialing','active')
       GROUP BY p.code,p.name ORDER BY p.price_cents`
    );
    return { metrics, planMix: plans.rows };
  });
}
