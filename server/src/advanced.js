import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const root='/organisations/:orgId/advanced';
const admin=allow('owner','admin'),member=allow('owner','admin','beneficiary'),beneficiary=allow('beneficiary');
const uuid=z.uuid(),title=z.string().trim().min(2).max(200),note=z.string().trim().min(1).max(4000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const isAdmin=r=>['owner','admin'].includes(r.tenant.role);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'advanced',id,{}]);}
const stages={research:['concept','validation','prototype','pilot','licensing','commercialised'],ip:['identified','ownership_review','prior_art_review','filing_planned','filed','registered','abandoned'],export:['assessment','market_research','compliance_review','buyer_validation','market_entry','active']};
const record=z.object({kind:z.enum(['research','ip','export']),title,description:note,stage:z.string().max(40),nextAction:note,dueOn:z.iso.date().nullable()}).refine(d=>stages[d.kind].includes(d.stage));
export async function advancedRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=[r.tenant.id,r.user.id,isAdmin(r)];
 const assets=(await c.query("SELECT * FROM ecosystem_assets WHERE (organisation_id=$1 AND $2::boolean) OR (status='published' AND EXISTS(SELECT 1 FROM ecosystem_directory d WHERE d.organisation_id=ecosystem_assets.organisation_id AND d.published)) ORDER BY created_at DESC LIMIT 200",[a[0],a[2]])).rows;
 const requests=(await c.query('SELECT id,asset_id,source_org,target_org,summary,status,outcome,created_at FROM ecosystem_asset_requests WHERE ($3::boolean AND (source_org=$1 OR target_org=$1)) OR (NOT $3::boolean AND source_org=$1 AND beneficiary_id=$2) ORDER BY created_at DESC LIMIT 200',a)).rows;
 const enrolments=(await c.query('SELECT e.id,p.name AS programme_name,u.email FROM enrolments e JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id JOIN users u ON u.id=e.beneficiary_id WHERE e.organisation_id=$1 AND ($3::boolean OR e.beneficiary_id=$2) ORDER BY p.name',a)).rows;
 const records=(await c.query('SELECT i.* FROM innovation_records i JOIN enrolments e ON e.id=i.enrolment_id AND e.organisation_id=i.organisation_id WHERE i.organisation_id=$1 AND ($3::boolean OR e.beneficiary_id=$2) ORDER BY i.updated_at DESC LIMIT 200',a)).rows;
 return {assets,requests,enrolments,records,stages};
 }));
 app.post(root+'/assets',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({kind:z.enum(['professional','equipment','facility','partnership']),title,description:note,country:title.max(100),region:title.max(100)}).parse(r.body);
 const row=(await c.query('INSERT INTO ecosystem_assets(organisation_id,kind,title,description,country,region) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[r.tenant.id,d.kind,d.title,d.description,d.country,d.region])).rows[0];await audit(c,r,'asset.created',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/assets/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['published','closed'])}).parse(r.body);
 const row=(await c.query("UPDATE ecosystem_assets SET status=$3 WHERE organisation_id=$1 AND id=$2 AND (($3='published' AND status='draft' AND EXISTS(SELECT 1 FROM ecosystem_directory WHERE organisation_id=$1 AND published)) OR ($3='closed' AND status IN ('draft','published'))) RETURNING *",[r.tenant.id,uuid.parse(r.params.id),d.status])).rows[0];
 if(!row)return reply.code(409).send({error:'Invalid transition or publish your ecosystem directory first'});await audit(c,r,'asset.status_changed',row.id);return row;
 }));
 app.post(root+'/requests',{preHandler:beneficiary},async(r,reply)=>tx(r,async c=>{
 const d=z.object({assetId:uuid,summary:note,consent:z.literal(true)}).parse(r.body);
 const row=(await c.query("INSERT INTO ecosystem_asset_requests(asset_id,source_org,target_org,beneficiary_id,summary) SELECT a.id,$1,a.organisation_id,$2,$4 FROM ecosystem_assets a JOIN ecosystem_directory p ON p.organisation_id=a.organisation_id AND p.published WHERE a.id=$3 AND a.status='published' AND a.organisation_id<>$1 ON CONFLICT DO NOTHING RETURNING id,status",[r.tenant.id,r.user.id,d.assetId,d.summary])).rows[0];
 if(!row)return reply.code(409).send({error:'Listing unavailable or already requested'});await audit(c,r,'asset.requested',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/requests/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['accepted','declined','withdrawn','completed']),outcome:note}).parse(r.body);
 const row=(await c.query("UPDATE ecosystem_asset_requests SET status=$3,outcome=$4 WHERE id=$2 AND (($5::boolean AND target_org=$1 AND ((status='pending' AND $3 IN ('accepted','declined')) OR (status='accepted' AND $3='completed'))) OR (NOT $5::boolean AND source_org=$1 AND beneficiary_id=$6 AND status IN ('pending','accepted') AND $3='withdrawn')) RETURNING id,status",[r.tenant.id,uuid.parse(r.params.id),d.status,d.outcome,isAdmin(r),r.user.id])).rows[0];
 if(!row)return reply.code(409).send({error:'Request unavailable or invalid transition'});await audit(c,r,'asset.request_status',row.id);return row;
 }));
 app.post(root+'/records/:enrolmentId',{preHandler:beneficiary},async(r,reply)=>tx(r,async c=>{
 const d=record.parse(r.body);
 const row=(await c.query('INSERT INTO innovation_records(organisation_id,enrolment_id,kind,title,description,stage,next_action,due_on) SELECT $1,e.id,$4,$5,$6,$7,$8,$9 FROM enrolments e WHERE e.organisation_id=$1 AND e.id=$2 AND e.beneficiary_id=$3 RETURNING *',[r.tenant.id,uuid.parse(r.params.enrolmentId),r.user.id,d.kind,d.title,d.description,d.stage,d.nextAction,d.dueOn])).rows[0];
 if(!row)return reply.code(404).send({error:'Your enrolment not found'});await audit(c,r,'innovation.created',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/records/:id',{preHandler:beneficiary},async(r,reply)=>tx(r,async c=>{
 const d=z.object({stage:z.string().max(40),nextAction:note,dueOn:z.iso.date().nullable(),revision:z.number().int().positive()}).parse(r.body);
 const id=uuid.parse(r.params.id);
 const old=(await c.query('SELECT i.kind FROM innovation_records i JOIN enrolments e ON e.id=i.enrolment_id AND e.organisation_id=i.organisation_id WHERE i.organisation_id=$1 AND i.id=$2 AND e.beneficiary_id=$3 FOR UPDATE OF i',[r.tenant.id,id,r.user.id])).rows[0];
 if(!old||!stages[old.kind].includes(d.stage))return reply.code(400).send({error:'Record or stage unavailable'});
 const row=(await c.query('UPDATE innovation_records SET stage=$3,next_action=$4,due_on=$5,revision=revision+1,updated_at=now() WHERE organisation_id=$1 AND id=$2 AND revision=$6 RETURNING *',[r.tenant.id,id,d.stage,d.nextAction,d.dueOn,d.revision])).rows[0];
 if(!row)return reply.code(409).send({error:'Record changed; reload'});await audit(c,r,'innovation.updated',id);return row;
 }));
}
