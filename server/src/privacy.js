import { z } from 'zod';
import { pool, privilegedPool, transaction } from './db.js';
import { requireUser } from './auth.js';
import { requirePlatformAdmin } from './platform-admin.js';

const requestInput = z.object({
  requestType: z.enum(['access', 'export', 'erasure', 'correction', 'objection', 'restriction']),
  organisationId: z.uuid().optional(),
  details: z.string().trim().max(5000).default('')
});

const userShape = `id,organisation_id,kind AS request_type,status,details,due_at,
  decision_note AS decision_notes,created_at,updated_at,completed_at`;

async function audit(client, actorId, organisationId, action, requestId, metadata = {}) {
  await client.query(
    `INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata)
     VALUES($1,$2,$3,'privacy_request',$4,$5)`,
    [organisationId, actorId, action, requestId, metadata]
  );
}

export async function privacyRoutes(app) {
  app.post('/privacy/requests', { preHandler: requireUser }, async (request, reply) => {
    const data = requestInput.parse(request.body);
    if (data.organisationId) {
      const { rows } = await pool.query(
        'SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2 AND active=true',
        [data.organisationId, request.user.id]
      );
      if (!rows.length) return reply.code(403).send({ error: 'Organisation access denied' });
    }
    const { rows } = await pool.query(
      `INSERT INTO privacy_requests(user_id,organisation_id,kind,details)
       VALUES($1,$2,$3,$4) RETURNING ${userShape}`,
      [request.user.id, data.organisationId || null, data.requestType, data.details]
    );
    await pool.query(
      `INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata)
       VALUES($1,$2,'privacy.request_submitted','privacy_request',$3,$4)`,
      [data.organisationId || null, request.user.id, rows[0].id, { requestType: data.requestType }]
    );
    return reply.code(201).send(rows[0]);
  });

  app.get('/privacy/requests', { preHandler: requireUser }, async request => {
    const { rows } = await pool.query(
      `SELECT ${userShape} FROM privacy_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,
      [request.user.id]
    );
    return { data: rows };
  });

  app.get('/platform-admin/privacy-requests', { preHandler: requirePlatformAdmin }, async request => {
    const query = z.object({
      status: z.enum(['pending', 'review', 'approved', 'refused', 'completed', 'cancelled']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50)
    }).parse(request.query || {});
    const { rows } = await privilegedPool.query(
      `SELECT pr.id,pr.organisation_id,pr.kind AS request_type,pr.status,pr.details,pr.due_at,
         pr.decision_note AS decision_notes,pr.assigned_to,pr.completion_metadata,
         pr.created_at,pr.updated_at,pr.completed_at,u.email AS requester_email
       FROM privacy_requests pr JOIN users u ON u.id=pr.user_id
       WHERE ($1::text IS NULL OR pr.status=$1)
       ORDER BY CASE WHEN pr.status IN ('pending','review') THEN 0 ELSE 1 END, pr.due_at ASC
       LIMIT $2 OFFSET $3`,
      [query.status || null, query.limit, (query.page - 1) * query.limit]
    );
    return { data: rows, page: query.page, limit: query.limit };
  });

  app.patch('/platform-admin/privacy-requests/:id', { preHandler: requirePlatformAdmin }, async (request, reply) => {
    const id = z.uuid().parse(request.params.id);
    const data = z.object({
      status: z.enum(['review', 'approved', 'refused', 'cancelled']).optional(),
      assignedTo: z.uuid().nullable().optional(),
      decisionNotes: z.string().trim().max(5000).optional(),
      dueAt: z.iso.datetime().optional()
    }).refine(value => Object.keys(value).length > 0).parse(request.body);
    const updated = await transaction(async client => {
      const { rows } = await client.query(
        `UPDATE privacy_requests SET
          status=COALESCE($2,status),assigned_to=COALESCE($3,assigned_to),
          decision_note=COALESCE($4,decision_note),due_at=COALESCE($5,due_at),updated_at=now()
         WHERE id=$1 AND status<>'completed' RETURNING *`,
        [id, data.status || null, data.assignedTo ?? null, data.decisionNotes ?? null, data.dueAt || null]
      );
      if (rows[0]) await audit(client, request.user.id, rows[0].organisation_id, 'privacy.request_updated', id, data);
      return rows[0];
    }, privilegedPool);
    if (!updated) return reply.code(404).send({ error: 'Open privacy request not found' });
    return updated;
  });

  app.post('/platform-admin/privacy-requests/:id/complete', { preHandler: requirePlatformAdmin }, async (request, reply) => {
    const id = z.uuid().parse(request.params.id);
    const data = z.object({ decisionNotes: z.string().trim().min(20).max(5000), fulfilmentReference: z.string().trim().min(5).max(200), retentionReviewed: z.literal(true), fulfilled: z.literal(true) }).parse(request.body || {});
    const completed = await transaction(async client => {
      const { rows } = await client.query('SELECT * FROM privacy_requests WHERE id=$1 FOR UPDATE', [id]);
      const privacyRequest = rows[0];
      if (!privacyRequest || privacyRequest.status !== 'approved') return null;
      // Manual completion only, after the officer confirms actual fulfilment outside this endpoint.
      const metadata={method:'documented_manual_fulfilment',reference:data.fulfilmentReference,retentionReviewed:true,confirmedBy:request.user.id,confirmedAt:new Date().toISOString()};
      const updated = await client.query(
        `UPDATE privacy_requests SET status='completed',decision_note=$2,completion_metadata=$3,
           completed_at=now(),updated_at=now() WHERE id=$1 RETURNING *`,
        [id, data.decisionNotes, metadata]
      );
      await audit(client, request.user.id, privacyRequest.organisation_id, 'privacy.request_completed', id, {
        requestType: privacyRequest.kind
      });
      return updated.rows[0];
    }, privilegedPool);
    if (!completed) return reply.code(409).send({ error: 'Approved privacy request required' });
    return completed;
  });
}
