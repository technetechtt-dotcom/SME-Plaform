import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const base='/organisations/:orgId/ecosystem';
const member=allow('owner','admin','beneficiary'),admin=allow('owner','admin'),beneficiary=allow('beneficiary');
const uuid=z.uuid(), title=z.string().trim().min(2).max(200), summary=z.string().trim().min(1).max(4000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const isAdmin=r=>['owner','admin'].includes(r.tenant.role);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'ecosystem',id,{}]);}
export async function ecosystemRoutes(app){
 app.get(base,{preHandler:member},async r=>tx(r,async c=>{
  const org=r.tenant.id;
  const directory=(await c.query('SELECT * FROM ecosystem_directory WHERE published OR (organisation_id=$1 AND $2::boolean) ORDER BY display_name LIMIT 200',[org,isAdmin(r)])).rows;
  const opportunities=(await c.query(`SELECT o.*,d.display_name FROM ecosystem_opportunities o LEFT JOIN ecosystem_directory d ON d.organisation_id=o.organisation_id WHERE (o.organisation_id=$1 AND $2::boolean) OR (o.status='published' AND o.deadline>=current_date AND d.published) ORDER BY o.created_at DESC LIMIT 200`,[org,isAdmin(r)])).rows;
  const requests=(await c.query(`SELECT id,source_org,target_org,opportunity_id,kind,summary,status,decision_note,updated_at FROM ecosystem_requests WHERE ($2::boolean AND (source_org=$1 OR target_org=$1)) OR (source_org=$1 AND beneficiary_id=$3 AND NOT $2::boolean) ORDER BY updated_at DESC LIMIT 200`,[org,isAdmin(r),r.user.id])).rows;
  return {directory,opportunities,requests};
 }));
 app.post(base+'/directory',{preHandler:admin},async r=>tx(r,async c=>{
  const d=z.object({displayName:title,services:summary,published:z.boolean()}).parse(r.body);
  const row=(await c.query('INSERT INTO ecosystem_directory(organisation_id,display_name,services,published) VALUES($1,$2,$3,$4) ON CONFLICT(organisation_id) DO UPDATE SET display_name=EXCLUDED.display_name,services=EXCLUDED.services,published=EXCLUDED.published RETURNING *',[r.tenant.id,d.displayName,d.services,d.published])).rows[0];
  await audit(c,r,'ecosystem.directory_saved',r.tenant.id);return row;
 }));
 app.post(base+'/opportunities',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const d=z.object({title,requirements:z.string().trim().min(1).max(10000),deadline:z.iso.date()}).parse(r.body);
  const row=(await c.query("INSERT INTO ecosystem_opportunities(organisation_id,title,requirements,deadline) SELECT $1,$2,$3,$4 WHERE $4::date>=current_date RETURNING *",[r.tenant.id,d.title,d.requirements,d.deadline])).rows[0];
  if(!row)return reply.code(400).send({error:'Deadline must not be in the past'});await audit(c,r,'ecosystem.opportunity_created',row.id);return reply.code(201).send(row);
 }));
 app.patch(base+'/opportunities/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const d=z.object({status:z.enum(['published','closed'])}).parse(r.body);
  const row=(await c.query(`UPDATE ecosystem_opportunities SET status=$3 WHERE id=$2 AND organisation_id=$1 AND (($3='published' AND status='draft' AND deadline>=current_date AND EXISTS(SELECT 1 FROM ecosystem_directory WHERE organisation_id=$1 AND published)) OR ($3='closed' AND status IN ('draft','published'))) RETURNING *`,[r.tenant.id,uuid.parse(r.params.id),d.status])).rows[0];
  if(!row)return reply.code(409).send({error:'Invalid transition; publish your directory profile first'});await audit(c,r,'ecosystem.opportunity_status',row.id);return row;
 }));
 app.post(base+'/requests',{preHandler:beneficiary},async(r,reply)=>tx(r,async c=>{
  const d=z.discriminatedUnion('kind',[z.object({kind:z.literal('referral'),targetOrg:uuid,summary,consent:z.literal(true)}),z.object({kind:z.literal('supplier'),opportunityId:uuid,summary,consent:z.literal(true)})]).parse(r.body);
  const target=d.kind==='referral'?(await c.query('SELECT organisation_id FROM ecosystem_directory WHERE organisation_id=$1 AND published',[d.targetOrg])).rows[0]:(await c.query("SELECT o.organisation_id FROM ecosystem_opportunities o JOIN ecosystem_directory d ON d.organisation_id=o.organisation_id AND d.published WHERE o.id=$1 AND o.status='published' AND o.deadline>=current_date",[d.opportunityId])).rows[0];
  if(!target||target.organisation_id===r.tenant.id)return reply.code(400).send({error:'Choose an available external organisation'});
  const row=(await c.query('INSERT INTO ecosystem_requests(source_org,target_org,beneficiary_id,opportunity_id,kind,summary) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,status',[r.tenant.id,target.organisation_id,r.user.id,d.kind==='supplier'?d.opportunityId:null,d.kind,d.summary])).rows[0];
  await audit(c,r,'ecosystem.request_consented',row.id);return reply.code(201).send(row);
 }));
 app.patch(base+'/requests/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
  const d=z.object({status:z.enum(['accepted','declined','withdrawn','completed']),note:z.string().trim().min(1).max(2000)}).parse(r.body);
  const row=(await c.query(`UPDATE ecosystem_requests SET status=$3,decision_note=$4,updated_at=now() WHERE id=$2 AND (($5::boolean AND target_org=$1 AND ((status='pending' AND $3 IN ('accepted','declined')) OR (status='accepted' AND $3='completed'))) OR (NOT $5::boolean AND source_org=$1 AND beneficiary_id=$6 AND status IN ('pending','accepted') AND $3='withdrawn')) RETURNING id,status`,[r.tenant.id,uuid.parse(r.params.id),d.status,d.note,isAdmin(r),r.user.id])).rows[0];
  if(!row)return reply.code(409).send({error:'Request unavailable or invalid transition'});await audit(c,r,'ecosystem.request_status',row.id);return row;
 }));
}
