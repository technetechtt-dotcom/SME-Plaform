import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const base='/organisations/:orgId/graduation';
const member=allow('owner','admin','mentor','beneficiary'),admin=allow('owner','admin');
const uuid=z.uuid();
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const args=r=>[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
const requirements=`SELECT e.id,e.programme_id,e.beneficiary_id,p.name AS programme_name,u.email,
 (SELECT count(*)::int FROM incubation_modules m WHERE m.organisation_id=e.organisation_id AND m.programme_id=e.programme_id) AS total,
 (SELECT count(*)::int FROM incubation_modules m JOIN incubation_submissions s ON s.module_id=m.id AND s.organisation_id=m.organisation_id AND s.beneficiary_id=e.beneficiary_id AND s.status='approved' WHERE m.organisation_id=e.organisation_id AND m.programme_id=e.programme_id AND m.published) AS approved,
 (SELECT count(*)::int FROM development_milestones m WHERE m.organisation_id=e.organisation_id AND m.enrolment_id=e.id AND m.status<>'completed') AS open_milestones
 FROM enrolments e JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id JOIN users u ON u.id=e.beneficiary_id`;
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'graduation',id,{}]);}
export async function graduationRoutes(app){
 app.get(base,{preHandler:member},async r=>tx(r,async c=>{
  const a=args(r);
  const enrolments=(await c.query(requirements+' WHERE '+scope+' ORDER BY p.name,u.email',a)).rows;
  const certificates=(await c.query(`SELECT g.* FROM incubation_graduations g JOIN enrolments e ON e.organisation_id=g.organisation_id AND e.programme_id=g.programme_id AND e.beneficiary_id=g.beneficiary_id WHERE ${scope} ORDER BY g.issued_at DESC`,a)).rows;
  const followups=(await c.query(`SELECT f.* FROM alumni_followups f JOIN enrolments e ON e.organisation_id=f.organisation_id AND e.programme_id=f.programme_id AND e.beneficiary_id=f.beneficiary_id WHERE ${scope} ORDER BY f.period DESC`,a)).rows;
  return {enrolments,certificates,followups};
 }));
 app.post(base+'/:id/issue',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const id=uuid.parse(r.params.id),org=r.tenant.id;
  const e=(await c.query('SELECT * FROM enrolments WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
  if(!e)return reply.code(404).send({error:'Enrolment not found'});
  // Serialise curriculum mutations and issuance with the programme row.
  await c.query('SELECT id FROM programmes WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[org,e.programme_id]);
  const check=(await c.query(requirements+' WHERE e.organisation_id=$1 AND e.id=$2',[org,id])).rows[0];
  if(!check.total||check.total!==check.approved||check.open_milestones)return reply.code(409).send({error:'All curriculum modules must be published and approved and all milestones completed'});
  const extra=(await c.query(`SELECT EXISTS(SELECT 1 FROM programme_learning_rules l WHERE l.organisation_id=$1 AND l.programme_id=$2 AND ((l.require_plans AND (NOT EXISTS(SELECT 1 FROM mentor_development_plans p WHERE p.enrolment_id=$3 AND p.status='completed') OR EXISTS(SELECT 1 FROM mentor_development_plans p WHERE p.enrolment_id=$3 AND p.status NOT IN ('completed','cancelled')))) OR (l.require_assessments AND EXISTS(SELECT 1 FROM incubation_modules m WHERE m.organisation_id=$1 AND m.programme_id=$2 AND NOT EXISTS(SELECT 1 FROM module_assessments a JOIN module_assessment_results ar ON ar.assessment_id=a.id AND ar.beneficiary_id=$4 AND ar.passed WHERE a.module_id=m.id))))) AS blocked`,[org,e.programme_id,e.id,e.beneficiary_id])).rows[0];
  if(extra.blocked)return reply.code(409).send({error:'Configured plan or assessment requirements are incomplete'});
  const snapshot=(await c.query('SELECT id,title,revision,position FROM incubation_modules WHERE organisation_id=$1 AND programme_id=$2 ORDER BY position',[org,e.programme_id])).rows;
  const g=(await c.query('INSERT INTO incubation_graduations(organisation_id,programme_id,beneficiary_id,issued_by,programme_name,module_count,curriculum_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING *',[org,e.programme_id,e.beneficiary_id,r.user.id,check.programme_name,check.total,JSON.stringify(snapshot)])).rows[0];
  if(!g)return reply.code(409).send({error:'A completion record already exists'});await audit(c,r,'graduation.issued',g.id);return reply.code(201).send(g);
 }));
 app.patch(base+'/certificates/:id/revoke',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const d=z.object({reason:z.string().trim().min(5).max(2000)}).parse(r.body);
  const g=(await c.query('UPDATE incubation_graduations SET revoked_at=now(),revoked_by=$3,revocation_reason=$4 WHERE organisation_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING *',[r.tenant.id,uuid.parse(r.params.id),r.user.id,d.reason])).rows[0];
  if(!g)return reply.code(409).send({error:'Active completion record not found'});await audit(c,r,'graduation.revoked',g.id);return g;
 }));
 app.post(base+'/:id/followups',{preHandler:allow('beneficiary')},async(r,reply)=>tx(r,async c=>{
  const d=z.object({period:z.iso.date().refine(x=>x.endsWith('-01')),revenueCents:z.number().int().min(0).max(100000000000),jobs:z.number().int().min(0).max(1000000),supportNeeds:z.string().trim().max(4000)}).parse(r.body);
  const row=(await c.query(`INSERT INTO alumni_followups(organisation_id,programme_id,beneficiary_id,period,revenue_cents,jobs,support_needs) SELECT g.organisation_id,g.programme_id,g.beneficiary_id,$4,$5,$6,$7 FROM incubation_graduations g JOIN enrolments e ON e.organisation_id=g.organisation_id AND e.programme_id=g.programme_id AND e.beneficiary_id=g.beneficiary_id WHERE e.organisation_id=$1 AND e.id=$2 AND e.beneficiary_id=$3 AND g.revoked_at IS NULL AND $4::date>=date_trunc('month',g.issued_at)::date AND $4::date<=current_date ON CONFLICT DO NOTHING RETURNING *`,[r.tenant.id,uuid.parse(r.params.id),r.user.id,d.period,d.revenueCents,d.jobs,d.supportNeeds])).rows[0];
  if(!row)return reply.code(409).send({error:'Active graduation required, reporting month invalid or already recorded'});await audit(c,r,'alumni.followup_recorded',row.id);return reply.code(201).send(row);
 }));
}
