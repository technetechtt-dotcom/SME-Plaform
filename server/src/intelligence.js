import {z} from 'zod';
import {pool,transaction} from './db.js';
import {requireTenant,allow} from './auth.js';
const id=z.uuid(),note=z.string().trim().min(3).max(5000),cents=z.number().int().min(0).max(1000000000000);
const staff=allow('owner','admin','mentor');
const args=r=>[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
const access="($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
async function audit(c,r,action,entity,entityId,metadata={}){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,entity,entityId,metadata]);}
export async function intelligenceRoutes(app){
 const base='/organisations/:orgId';
 app.get(base+'/growth-passport',{preHandler:requireTenant},async r=>{
  const {rows}=await pool.query(`SELECT e.id,p.name AS programme_name,a.business_name,
 COALESCE((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.period) FROM growth_observations o WHERE o.enrolment_id=e.id),'[]') AS observations,
 COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.created_at DESC) FROM growth_interventions g WHERE g.enrolment_id=e.id),'[]') AS interventions
 FROM enrolments e JOIN programmes p ON p.id=e.programme_id LEFT JOIN applications a ON a.id=e.application_id WHERE e.organisation_id=$1 AND ${access} ORDER BY e.created_at DESC LIMIT 100`,args(r));
 return {data:rows};
 });
 app.post(base+'/growth-observations',{preHandler:requireTenant},async(r,reply)=>{
 const d=z.object({enrolmentId:id,period:z.iso.date(),kind:z.enum(['baseline','followup']),revenueCents:cents,expensesCents:cents,employees:z.number().int().min(0).max(1000000),evidenceNote:z.string().max(5000).default('')}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[e]}=await c.query(`SELECT e.id FROM enrolments e WHERE e.organisation_id=$1 AND ${access} AND e.id=$5 FOR UPDATE`,[...args(r),d.enrolmentId]);if(!e)return null;
 if(d.kind==='followup'){const {rows:[b]}=await c.query("SELECT period::text FROM growth_observations WHERE enrolment_id=$1 AND kind='baseline'",[e.id]);if(!b||d.period<=b.period)return null;}
 const {rows:[o]}=await c.query('INSERT INTO growth_observations(organisation_id,enrolment_id,period,kind,revenue_cents,expenses_cents,employees,evidence_note,submitted_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[r.tenant.id,e.id,d.period,d.kind,d.revenueCents,d.expensesCents,d.employees,d.evidenceNote,r.user.id]);await audit(c,r,'growth.observation_submitted','growth_observation',o.id);return o;});
 if(!row)return reply.code(409).send({error:'Accessible enrolment and earlier baseline required'});return reply.code(201).send(row);
 });
 app.patch(base+'/growth-observations/:id/review',{preHandler:staff},async(r,reply)=>{
 const d=z.object({note}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[o]}=await c.query(`UPDATE growth_observations o SET evidence_level=2,review_note=$6,reviewed_by=$2,reviewed_at=now() FROM enrolments e WHERE o.organisation_id=$1 AND e.id=o.enrolment_id AND ${access} AND o.id=$5 AND o.submitted_by<>$2 AND o.evidence_level<2 RETURNING o.*`,[...args(r),id.parse(r.params.id),d.note]);if(o)await audit(c,r,'growth.observation_reviewed','growth_observation',o.id);return o;});
 if(!row)return reply.code(409).send({error:'Observation unavailable, already reviewed or self-review forbidden'});return row;
 });
 app.post(base+'/interventions',{preHandler:staff},async(r,reply)=>{
 const d=z.object({enrolmentId:id,description:note,costCents:cents.default(0)}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[g]}=await c.query(`INSERT INTO growth_interventions(organisation_id,enrolment_id,description,cost_cents,created_by) SELECT $1,e.id,$6,$7,$2 FROM enrolments e WHERE e.organisation_id=$1 AND ${access} AND e.id=$5 RETURNING *`,[...args(r),d.enrolmentId,d.description,d.costCents]);if(g)await audit(c,r,'intervention.created','intervention',g.id);return g;});
 if(!row)return reply.code(404).send({error:'Assigned enrolment not found'});return reply.code(201).send(row);
 });
 app.patch(base+'/interventions/:id',{preHandler:staff},async(r,reply)=>{
 const d=z.object({status:z.enum(['active','completed','cancelled']),outcome:note}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[g]}=await c.query(`UPDATE growth_interventions g SET status=$6,outcome_note=$7 FROM enrolments e WHERE g.organisation_id=$1 AND e.id=g.enrolment_id AND ${access} AND g.id=$5 AND ((g.status='planned' AND $6 IN ('active','cancelled')) OR (g.status='active' AND $6 IN ('completed','cancelled'))) RETURNING g.*`,[...args(r),id.parse(r.params.id),d.status,d.outcome]);if(g)await audit(c,r,'intervention.'+d.status,'intervention',g.id);return g;});if(!row)return reply.code(409).send({error:'Invalid intervention transition'});return row;
 });

 app.get(base+'/milestone-evidence',{preHandler:requireTenant},async r=>{
 const {rows}=await pool.query(`SELECT v.*,m.title,e.programme_id,p.name AS programme_name,d.filename FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id JOIN enrolments e ON e.id=m.enrolment_id JOIN programmes p ON p.id=e.programme_id JOIN private_documents d ON d.id=v.document_id WHERE v.organisation_id=$1 AND ${access} ORDER BY v.created_at DESC LIMIT 200`,args(r));return {data:rows};
 });
 app.post(base+'/milestone-evidence',{preHandler:allow('beneficiary')},async(r,reply)=>{
 const d=z.object({milestoneId:id,documentId:id,note}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[v]}=await c.query(`INSERT INTO milestone_evidence(organisation_id,milestone_id,submitted_by,document_id,note) SELECT $1,m.id,$2,$4,$5 FROM development_milestones m JOIN enrolments e ON e.id=m.enrolment_id JOIN private_documents d ON d.id=$4 AND d.organisation_id=$1 AND d.owner_id=$2 WHERE m.organisation_id=$1 AND m.id=$3 AND e.beneficiary_id=$2 RETURNING *`,[r.tenant.id,r.user.id,d.milestoneId,d.documentId,d.note]);if(v)await audit(c,r,'evidence.submitted','milestone_evidence',v.id);return v;});if(!row)return reply.code(404).send({error:'Milestone or owned document not found'});return reply.code(201).send(row);
 });
 app.patch(base+'/milestone-evidence/:id',{preHandler:staff},async(r,reply)=>{
 const d=z.object({status:z.enum(['approved','returned']),note}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[v]}=await c.query(`UPDATE milestone_evidence v SET status=$6,review_note=$7,reviewed_by=$2,reviewed_at=now() FROM development_milestones m JOIN enrolments e ON e.id=m.enrolment_id WHERE v.organisation_id=$1 AND v.milestone_id=m.id AND ${access} AND v.id=$5 AND v.status='submitted' AND v.submitted_by<>$2 RETURNING v.*`,[...args(r),id.parse(r.params.id),d.status,d.note]);if(v){if(d.status==='approved')await c.query("UPDATE development_milestones SET status='completed' WHERE id=$1 AND organisation_id=$2",[v.milestone_id,r.tenant.id]);await audit(c,r,'evidence.'+d.status,'milestone_evidence',v.id);}return v;});if(!row)return reply.code(409).send({error:'Evidence unavailable or invalid transition'});return row;
 });

 app.get(base+'/impact-report',{preHandler:allow('owner','admin')},async r=>{
 const {rows}=await pool.query(`SELECT p.id,p.name,p.budget_cents,
 (SELECT count(*) FROM enrolments e WHERE e.programme_id=p.id) AS enrolled,
 (SELECT count(*) FROM development_milestones m JOIN enrolments e ON e.id=m.enrolment_id WHERE e.programme_id=p.id) AS milestones,
 (SELECT count(DISTINCT v.milestone_id) FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id JOIN enrolments e ON e.id=m.enrolment_id WHERE e.programme_id=p.id AND v.status='approved') AS evidence_approved,
 (SELECT COALESCE(sum(l.amount_cents),0) FROM ledger_entries l JOIN milestone_signoffs s ON s.id=l.signoff_id WHERE s.programme_id=p.id) AS allocated_cents,
 (SELECT count(*) FROM growth_interventions g JOIN enrolments e ON e.id=g.enrolment_id WHERE e.programme_id=p.id AND g.status='completed') AS completed_interventions,
 (SELECT COALESCE(sum(g.cost_cents),0) FROM growth_interventions g JOIN enrolments e ON e.id=g.enrolment_id WHERE e.programme_id=p.id AND g.status='completed') AS recorded_intervention_cost,
 (SELECT count(*) FROM enrolments e JOIN growth_observations b ON b.enrolment_id=e.id AND b.kind='baseline' JOIN LATERAL (SELECT o.* FROM growth_observations o WHERE o.enrolment_id=e.id AND o.kind='followup' ORDER BY period DESC LIMIT 1) f ON true WHERE e.programme_id=p.id AND b.evidence_level=2 AND f.evidence_level=2) AS reviewed_pairs,
 (SELECT COALESCE(sum(f.employees-b.employees),0) FROM enrolments e JOIN growth_observations b ON b.enrolment_id=e.id AND b.kind='baseline' JOIN LATERAL (SELECT o.* FROM growth_observations o WHERE o.enrolment_id=e.id AND o.kind='followup' ORDER BY period DESC LIMIT 1) f ON true WHERE e.programme_id=p.id AND b.evidence_level=2 AND f.evidence_level=2) AS reported_employment_change
 FROM programmes p WHERE p.organisation_id=$1 ORDER BY p.created_at DESC LIMIT 100`,[r.tenant.id]);
 return {data:rows,methodology:'Employment changes compare human-reviewed baselines and latest follow-ups only. Not independently audited or attributable to interventions. Counts are enrolments, not unique businesses.'};
 });
}
