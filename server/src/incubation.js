import { z } from 'zod';
import { allow } from './auth.js';
import { tenantTransaction } from './db.js';

const staff = allow('owner','admin','mentor');
const admin = allow('owner','admin');
const participant = allow('owner','admin','mentor','beneficiary');
const uuid = z.uuid();
const root = '/organisations/:orgId/incubation';
const text = z.string().trim().min(1).max(20000);
const isAdmin = r => ['owner','admin'].includes(r.tenant.role);
const tx = (r,fn) => tenantTransaction(r.tenant.id,r.user.id,fn);
async function audit(c,r,action,id) {
 await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'incubation',id,{}]);
}
export async function incubationRoutes(app) {
 app.get(root,{preHandler:participant},async r=>tx(r,async c=>{
  const args=[r.tenant.id,r.user.id,isAdmin(r),r.tenant.role];
  const programmes=(await c.query(`SELECT DISTINCT p.id,p.name FROM programmes p WHERE p.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=p.organisation_id AND e.programme_id=p.id AND (($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2)))) ORDER BY p.name`,args)).rows;
  const modules=(await c.query(`SELECT m.* FROM incubation_modules m WHERE m.organisation_id=$1 AND ($3::boolean OR (m.published AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=m.organisation_id AND e.programme_id=m.programme_id AND (($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))))) ORDER BY m.programme_id,m.position`,args)).rows;
  const submissions=(await c.query(`SELECT s.*,u.email AS beneficiary_email FROM incubation_submissions s JOIN users u ON u.id=s.beneficiary_id JOIN enrolments e ON e.organisation_id=s.organisation_id AND e.programme_id=s.programme_id AND e.beneficiary_id=s.beneficiary_id WHERE s.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND s.beneficiary_id=$2)) ORDER BY s.updated_at DESC`,args)).rows;
  return {programmes,modules,submissions};
 }));
 app.post(root+'/modules',{preHandler:admin},async(r,reply)=>{
  const d=z.object({programmeId:uuid,title:z.string().trim().min(2).max(200),content:text,pathway:z.enum(['ideation','incubation','acceleration','enterprise','supplier']),position:z.number().int().min(1).max(1000)}).parse(r.body);
  const row=await tx(r,async c=>{
   await c.query('SELECT id FROM programmes WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[r.tenant.id,d.programmeId]);
   const {rows}=await c.query(`INSERT INTO incubation_modules(organisation_id,programme_id,title,content,pathway,position) SELECT $1,p.id,$3,$4,$5,$6 FROM programmes p WHERE p.organisation_id=$1 AND p.id=$2 AND NOT EXISTS(SELECT 1 FROM incubation_graduations g WHERE g.organisation_id=p.organisation_id AND g.programme_id=p.id) AND NOT EXISTS(SELECT 1 FROM incubation_modules x WHERE x.organisation_id=$1 AND x.programme_id=$2 AND x.position=$6) RETURNING *`,[r.tenant.id,d.programmeId,d.title,d.content,d.pathway,d.position]);
   if(rows[0])await audit(c,r,'incubation.module_created',rows[0].id);return rows[0];
  });
  return row?reply.code(201).send(row):reply.code(409).send({error:'Programme unavailable or position already used'});
 });
 app.patch(root+'/modules/:id/draft',{preHandler:admin},async(r,reply)=>{
  const d=z.object({title:z.string().trim().min(2).max(200),content:text,revision:z.number().int().min(1)}).parse(r.body);
  const row=await tx(r,async c=>{
   const {rows}=await c.query('UPDATE incubation_modules SET title=$3,content=$4,revision=revision+1 WHERE organisation_id=$1 AND id=$2 AND NOT published AND revision=$5 RETURNING *',[r.tenant.id,uuid.parse(r.params.id),d.title,d.content,d.revision]);
   if(rows[0])await audit(c,r,'incubation.draft_revised',rows[0].id);return rows[0];
  });return row||reply.code(409).send({error:'Draft unavailable or revision changed'});
 });
 app.patch(root+'/modules/:id/publish',{preHandler:admin},async(r,reply)=>{
  const row=await tx(r,async c=>{
   const {rows}=await c.query('UPDATE incubation_modules SET published=true WHERE organisation_id=$1 AND id=$2 AND NOT published RETURNING *',[r.tenant.id,uuid.parse(r.params.id)]);
   if(rows[0])await audit(c,r,'incubation.module_published',rows[0].id);return rows[0];
  });return row||reply.code(409).send({error:'Draft module not found'});
 });
 app.post(root+'/modules/:id/submission',{preHandler:allow('beneficiary')},async(r,reply)=>{
  const d=z.object({response:text}).parse(r.body);
  const row=await tx(r,async c=>{
   const {rows}=await c.query(`INSERT INTO incubation_submissions(organisation_id,programme_id,module_id,beneficiary_id,response) SELECT m.organisation_id,m.programme_id,m.id,$3,$4 FROM incubation_modules m JOIN enrolments e ON e.organisation_id=m.organisation_id AND e.programme_id=m.programme_id AND e.beneficiary_id=$3 WHERE m.organisation_id=$1 AND m.id=$2 AND m.published AND NOT EXISTS(SELECT 1 FROM programme_learning_rules l JOIN incubation_modules prior ON prior.organisation_id=l.organisation_id AND prior.programme_id=l.programme_id WHERE l.organisation_id=m.organisation_id AND l.programme_id=m.programme_id AND l.sequential AND prior.position<m.position AND NOT EXISTS(SELECT 1 FROM incubation_submissions ps WHERE ps.module_id=prior.id AND ps.beneficiary_id=$3 AND ps.status='approved')) ON CONFLICT(module_id,beneficiary_id) DO UPDATE SET response=EXCLUDED.response,status='submitted',feedback='',updated_at=now() WHERE incubation_submissions.status='returned' RETURNING *`,[r.tenant.id,uuid.parse(r.params.id),r.user.id,d.response]);
   if(rows[0])await audit(c,r,'incubation.submitted',rows[0].id);return rows[0];
  });return row||reply.code(409).send({error:'Module unavailable or submission already awaiting review or approved'});
 });
 app.patch(root+'/submissions/:id',{preHandler:staff},async(r,reply)=>{
  const d=z.object({status:z.enum(['approved','returned']),feedback:text}).parse(r.body);
  const row=await tx(r,async c=>{
   const {rows}=await c.query(`UPDATE incubation_submissions s SET status=$3,feedback=$4,updated_at=now() FROM enrolments e WHERE s.organisation_id=$1 AND s.id=$2 AND s.status='submitted' AND e.organisation_id=s.organisation_id AND e.programme_id=s.programme_id AND e.beneficiary_id=s.beneficiary_id AND ($5::boolean OR e.mentor_id=$6) RETURNING s.*`,[r.tenant.id,uuid.parse(r.params.id),d.status,d.feedback,isAdmin(r),r.user.id]);
   if(rows[0])await audit(c,r,'incubation.reviewed',rows[0].id);return rows[0];
  });return row||reply.code(409).send({error:'Pending assigned submission not found'});
 });
}
