import { z } from 'zod';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { tenantTransaction } from './db.js';
import { requireTenant } from './auth.js';
import { scanDocument, sha256 } from './document-scanner.js';

const uuid = z.uuid();
const maxBytes = 10 * 1024 * 1024;
const allowedMimeTypes = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp'
]);
const staffRoles = ['owner', 'admin', 'mentor'];
const adminRoles = ['owner', 'admin'];

// Documents are encrypted at rest (AES-256-GCM, tenant-bound AAD). Production
// must configure DOCUMENT_ENCRYPTION_KEY (or MFA_ENCRYPTION_KEY); outside
// production a database-derived key keeps local development friction-free.
export function documentEncryptionKey() {
  for (const raw of [process.env.DOCUMENT_ENCRYPTION_KEY, process.env.MFA_ENCRYPTION_KEY]) {
    if (!raw) continue;
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length === 32) return decoded;
  }
  if (process.env.NODE_ENV === 'production') return null;
  return createHash('sha256').update(process.env.DATABASE_URL || 'local-document-key').digest();
}

function mimeMatches(data, mime) {
  if (mime === 'application/pdf') return data.subarray(0, 5).toString() === '%PDF-';
  if (mime === 'image/png') return data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === 'image/jpeg') return data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255;
  return true;
}

async function audit(client, request, action, id, details = {}) {
  await client.query(
    `INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata)
     VALUES($1,$2,$3,'document',$4,$5)`,
    [request.tenant.id, request.user.id, action, id, details]
  );
}

const rowShape = `id,organisation_id,owner_id,programme_id,category,filename,mime_type,size_bytes,
  content_sha256 AS sha256,scan_status,scanner,scan_details,scanned_at,released_by,released_at,created_at`;

export async function documentRoutes(app) {
  app.post('/organisations/:orgId/documents', { preHandler: requireTenant }, async (request, reply) => {
    if (![...staffRoles, 'beneficiary'].includes(request.tenant.role)) {
      return reply.code(403).send({ error: 'Document upload is not available for this role' });
    }
    const data = z.object({
      filename: z.string().trim().min(1).max(255),
      mimeType: z.string().trim().min(3).max(120),
      category: z.string().trim().min(2).max(80).default('general'),
      programmeId: uuid.optional(),
      contentBase64: z.string().min(4).max(14_000_000).optional(),
      content: z.string().min(4).max(14_000_000).optional()
    }).parse(request.body);
    const encoded = data.contentBase64 || data.content;
    if (!encoded) return reply.code(400).send({ error: 'Document content is required' });
    if (!allowedMimeTypes.has(data.mimeType)) {
      return reply.code(415).send({ error: 'Unsupported document type' });
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.length > maxBytes || !mimeMatches(bytes, data.mimeType)) {
      return reply.code(400).send({ error: 'Invalid file format or size (maximum 10 MB)' });
    }
    const key = documentEncryptionKey();
    if (!key) return reply.code(503).send({ error: 'Encrypted document storage is not configured' });

    // Scan BEFORE storage; non-clean files are stored quarantined so an
    // administrator can review/rescan them, but they can never be downloaded.
    const scan = await scanDocument(bytes);
    const id = randomUUID();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(`${request.tenant.id}:${id}`));
    const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);

    const created = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `INSERT INTO private_documents(
           id,organisation_id,owner_id,programme_id,category,filename,mime_type,size_bytes,
           ciphertext,iv,auth_tag,content_sha256,scan_status,scanner,scan_details,scanned_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now())
         RETURNING ${rowShape}`,
        [id, request.tenant.id, request.user.id, data.programmeId || null, data.category,
          data.filename.replace(/[\\/]/g, '_'), data.mimeType, bytes.length,
          ciphertext, iv, cipher.getAuthTag(), sha256(bytes), scan.status, scan.scanner, scan]
      );
      if (rows[0]) await audit(client, request, 'document.uploaded', id, { scanStatus: scan.status, scanner: scan.scanner });
      return rows[0];
    });
    return reply.code(201).send(created);
  });

  app.get('/organisations/:orgId/documents', { preHandler: requireTenant }, async request => {
    const query = z.object({
      status: z.enum(['quarantined', 'clean', 'infected', 'rejected', 'deleted']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50)
    }).parse(request.query || {});
    const staff = adminRoles.includes(request.tenant.role);
    const data = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT ${rowShape} FROM private_documents
         WHERE organisation_id=$1 AND scan_status<>'deleted'
           AND ($2::text IS NULL OR scan_status=$2)
           AND ($3::boolean OR owner_id=$4 OR ($7='mentor' AND EXISTS(SELECT 1 FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id AND m.organisation_id=v.organisation_id JOIN enrolments e ON e.id=m.enrolment_id AND e.organisation_id=m.organisation_id WHERE v.document_id=private_documents.id AND v.organisation_id=$1 AND e.mentor_id=$4)))
         ORDER BY created_at DESC LIMIT $5 OFFSET $6`,
        [request.tenant.id, query.status || null, staff, request.user.id, query.limit, (query.page - 1) * query.limit,request.tenant.role]
      );
      return rows;
    });
    return { data, page: query.page, limit: query.limit };
  });

  app.get('/organisations/:orgId/documents/:id/download', { preHandler: requireTenant }, async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const key = documentEncryptionKey();
    if (!key) return reply.code(503).send({ error: 'Encrypted document storage is not configured' });
    const row = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `SELECT filename,mime_type,ciphertext,iv,auth_tag,scan_status FROM private_documents
         WHERE id=$1 AND organisation_id=$2
           AND ($3::boolean OR owner_id=$4 OR EXISTS(
             SELECT 1 FROM milestone_evidence v
             JOIN development_milestones m ON m.id=v.milestone_id
             JOIN enrolments e ON e.id=m.enrolment_id
             WHERE v.document_id=private_documents.id AND v.organisation_id=$2
               AND e.mentor_id=$4 AND $5='mentor'))`,
        [id, request.tenant.id, adminRoles.includes(request.tenant.role), request.user.id, request.tenant.role]
      );
      return rows[0];
    });
    if (!row) return reply.code(404).send({ error: 'Document not found' });
    if (row.scan_status !== 'clean') {
      return reply.code(423).send({ error: 'Document is quarantined until malware scanning marks it clean' });
    }
    const decipher = createDecipheriv('aes-256-gcm', key, row.iv);
    decipher.setAAD(Buffer.from(`${request.tenant.id}:${id}`));
    decipher.setAuthTag(row.auth_tag);
    const bytes = Buffer.concat([decipher.update(row.ciphertext), decipher.final()]);
    await tenantTransaction(request.tenant.id, request.user.id, async client => {
      await audit(client, request, 'document.downloaded', id);
    });
    const filename = row.filename.replace(/["\r\n]/g, '_');
    return reply
      .header('Cache-Control', 'no-store')
      .header('Content-Type', row.mime_type)
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(bytes);
  });

  app.post('/organisations/:orgId/documents/:id/release', { preHandler: requireTenant }, async (request, reply) => {
    if (!adminRoles.includes(request.tenant.role)) return reply.code(403).send({ error: 'Administrator access required' });
    const id = uuid.parse(request.params.id);
    const key = documentEncryptionKey();
    if (!key) return reply.code(503).send({ error: 'Encrypted document storage is not configured' });
    const existing = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        'SELECT ciphertext,iv,auth_tag,scan_status FROM private_documents WHERE id=$1 AND organisation_id=$2',
        [id, request.tenant.id]
      );
      return rows[0];
    });
    if (!existing?.ciphertext?.length) return reply.code(404).send({ error: 'Document content not found' });
    const decipher = createDecipheriv('aes-256-gcm', key, existing.iv);
    decipher.setAAD(Buffer.from(`${request.tenant.id}:${id}`));
    decipher.setAuthTag(existing.auth_tag);
    const bytes = Buffer.concat([decipher.update(existing.ciphertext), decipher.final()]);
    const scan = await scanDocument(bytes);
    if (scan.status !== 'clean') return reply.code(409).send({ error: 'Document did not pass rescanning', scan });
    const updated = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE private_documents SET scan_status='clean',scanner=$3,scan_details=$4,scanned_at=now(),
           released_by=$5,released_at=now()
         WHERE id=$1 AND organisation_id=$2 RETURNING ${rowShape}`,
        [id, request.tenant.id, scan.scanner, scan, request.user.id]
      );
      if (rows[0]) await audit(client, request, 'document.released_from_quarantine', id, { scanner: scan.scanner });
      return rows[0];
    });
    return updated;
  });

  app.delete('/organisations/:orgId/documents/:id', { preHandler: requireTenant }, async (request, reply) => {
    const id = uuid.parse(request.params.id);
    const staff = staffRoles.includes(request.tenant.role);
    const deleted = await tenantTransaction(request.tenant.id, request.user.id, async client => {
      const { rows } = await client.query(
        `UPDATE private_documents SET scan_status='deleted',ciphertext=''::bytea
         WHERE id=$1 AND organisation_id=$2 AND ($3::boolean OR owner_id=$4) RETURNING id`,
        [id, request.tenant.id, staff, request.user.id]
      );
      if (rows[0]) await audit(client, request, 'document.deleted', id);
      return rows[0];
    });
    if (!deleted) return reply.code(404).send({ error: 'Document not found' });
    return { ok: true };
  });
}
