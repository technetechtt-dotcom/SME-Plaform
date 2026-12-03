import { z } from 'zod';
import { createCipheriv,createDecipheriv,randomBytes,randomUUID,createHash } from 'node:crypto';
import { pool,transaction } from './db.js';
import { requireTenant } from './auth.js';
const maxBytes=524288;
const key=()=>{const raw=process.env.DOCUMENT_ENCRYPTION_KEY||'';return /^[0-9a-f]{64}$/i.test(raw)?Buffer.from(raw,'hex'):null;};
function mimeMatches(data,mime){
 if(mime==='application/pdf')return data.subarray(0,5).toString()==='%PDF-';
 if(mime==='image/png')return data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 return data.length>=3&&data[0]===255&&data[1]===216&&data[2]===255;
}
const admin=r=>['owner','admin'].includes(r.tenant.role);
export async function documentRoutes(app){
 app.get('/organisations/:orgId/documents',{preHandler:requireTenant},async r=>{
  const {rows}=await pool.query('SELECT id,filename,mime_type,size_bytes,created_at FROM private_documents WHERE organisation_id=$1 AND ($2::boolean OR owner_id=$3) ORDER BY created_at DESC LIMIT 100',[r.tenant.id,admin(r),r.user.id]);return {data:rows};
 });
 app.post('/organisations/:orgId/documents',{preHandler:requireTenant},async(r,reply)=>{
  if(!['owner','admin','beneficiary','mentor'].includes(r.tenant.role))return reply.code(403).send({error:'Upload forbidden'});
  const k=key();if(!k)return reply.code(503).send({error:'Encrypted storage is not configured'});
  const d=z.object({filename:z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9_.() -]+$/),mimeType:z.enum(['application/pdf','image/png','image/jpeg']),content:z.string().min(4).max(699052).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(r.body);
  const bytes=Buffer.from(d.content,'base64');
  if(!bytes.length||bytes.length>maxBytes||bytes.toString('base64')!==d.content||!mimeMatches(bytes,d.mimeType))return reply.code(400).send({error:'Invalid file format or size'});
  const id=randomUUID(),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',k,iv);
  cipher.setAAD(Buffer.from(r.tenant.id+':'+id));const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  await transaction(async client=>{await client.query('INSERT INTO private_documents(id,organisation_id,owner_id,filename,mime_type,size_bytes,ciphertext,iv,auth_tag,content_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[id,r.tenant.id,r.user.id,d.filename,d.mimeType,bytes.length,encrypted,iv,cipher.getAuthTag(),createHash('sha256').update(bytes).digest('hex')]);await client.query("INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id) VALUES($1,$2,'document.uploaded','document',$3)",[r.tenant.id,r.user.id,id]);});
  return reply.code(201).send({id});
 });
 app.get('/organisations/:orgId/documents/:id/download',{preHandler:requireTenant},async(r,reply)=>{
  const k=key();if(!k)return reply.code(503).send({error:'Encrypted storage is not configured'});
  const id=z.uuid().parse(r.params.id);
  const {rows:[d]}=await pool.query('SELECT * FROM private_documents WHERE organisation_id=$1 AND id=$2 AND ($3::boolean OR owner_id=$4 OR EXISTS(SELECT 1 FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id JOIN enrolments e ON e.id=m.enrolment_id WHERE v.document_id=private_documents.id AND v.organisation_id=$1 AND e.mentor_id=$4 AND $5=\'mentor\'))',[r.tenant.id,id,admin(r),r.user.id,r.tenant.role]);
  if(!d)return reply.code(404).send({error:'Document not found'});
  const decipher=createDecipheriv('aes-256-gcm',k,d.iv);decipher.setAAD(Buffer.from(r.tenant.id+':'+id));decipher.setAuthTag(d.auth_tag);
  const bytes=Buffer.concat([decipher.update(d.ciphertext),decipher.final()]);
  await pool.query("INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id) VALUES($1,$2,'document.downloaded','document',$3)",[r.tenant.id,r.user.id,id]);
  return reply.header('Cache-Control','no-store').header('Content-Disposition','attachment; filename="'+d.filename+'"').type('application/octet-stream').send(bytes);
 });
}
