import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const root='/organisations/:orgId/mentoring',staff=allow('owner','admin','mentor'),member=allow('owner','admin','mentor','beneficiary');
const uuid=z.uuid(),note=z.string().trim().min(1).max(4000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const isAdmin=r=>['owner','admin'].includes(r.tenant.role);
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
const args=r=>[r.tenant.id,r.user.id,isAdmin(r),r.tenant.role];
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'mentoring',id,{}]);}
export async function mentoringRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=args(r);
 const enrolments=(await c.query(`SELECT e.id,e.programme_id,e.beneficiary_id,e.mentor_id,p.name AS programme_name,u.email,mu.email AS mentor_email,
 (SELECT count(*)::int FROM incubation_modules m WHERE m.organisation_id=e.organisation_id AND m.programme_id=e.programme_id AND m.published) AS modules,
 (SELECT count(*)::int FROM incubation_submissions s WHERE s.organisation_id=e.organisation_id AND s.programme_id=e.programme_id AND s.beneficiary_id=e.beneficiary_id AND s.status='approved') AS approved,
 (SELECT count(*)::int FROM development_milestones m WHERE m.enrolment_id=e.id AND m.organisation_id=e.organisation_id AND m.status='completed') AS milestones_completed
 FROM enrolments e JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id JOIN users u ON u.id=e.beneficiary_id LEFT JOIN users mu ON mu.id=e.mentor_id WHERE ${scope} ORDER BY p.name,u.email LIMIT 200`,a)).rows;
 const modules=(await c.query(`SELECT m.id,m.programme_id,m.title FROM incubation_modules m WHERE m.organisation_id=$1 AND m.published AND EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=m.programme_id AND ${scope}) ORDER BY m.position`,a)).rows;
 const assignments=(await c.query(`SELECT l.*,m.title,e.id AS enrolment_id,COALESCE(s.status,'assigned') AS progress FROM mentor_learning_assignments l JOIN enrolments e ON e.organisation_id=l.organisation_id AND e.programme_id=l.programme_id AND e.beneficiary_id=l.beneficiary_id JOIN incubation_modules m ON m.id=l.module_id LEFT JOIN incubation_submissions s ON s.module_id=l.module_id AND s.beneficiary_id=l.beneficiary_id AND s.organisation_id=l.organisation_id WHERE ${scope} ORDER BY l.due_on LIMIT 500`,a)).rows;
 const plans=(await c.query(`SELECT d.* FROM mentor_development_plans d JOIN enrolments e ON e.id=d.enrolment_id AND e.organisation_id=d.organisation_id WHERE ${scope} ORDER BY d.due_on LIMIT 500`,a)).rows;
 const mentors=isAdmin(r)?(await c.query(`SELECT u.id,u.email,(SELECT count(*)::int FROM enrolments e WHERE e.organisation_id=m.organisation_id AND e.mentor_id=u.id) AS assigned,
 (SELECT count(*)::int FROM mentor_sessions s WHERE s.organisation_id=m.organisation_id AND s.mentor_id=u.id AND s.status='completed') AS completed_sessions
 FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 AND m.active AND m.role='mentor' AND u.disabled_at IS NULL ORDER BY u.email`,[a[0]])).rows:[];
 return {enrolments,modules,assignments,plans,mentors};
 }));
 app.post(root+'/assignments',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid,moduleId:uuid,dueOn:z.iso.date(),instructions:z.string().trim().max(4000)}).parse(r.body);
 const e=(await c.query('SELECT * FROM enrolments WHERE organisation_id=$1 AND id=$2 AND ($3::boolean OR mentor_id=$4) FOR UPDATE',[r.tenant.id,d.enrolmentId,isAdmin(r),r.user.id])).rows[0];
 if(!e)return reply.code(404).send({error:'Assigned enrolment not found'});
 const row=(await c.query('INSERT INTO mentor_learning_assignments(organisation_id,programme_id,beneficiary_id,module_id,assigned_by,due_on,instructions) SELECT $1,$2,$3,m.id,$5,$6,$7 FROM incubation_modules m WHERE m.organisation_id=$1 AND m.programme_id=$2 AND m.id=$4 AND m.published AND $6::date>=current_date ON CONFLICT DO NOTHING RETURNING *',[r.tenant.id,e.programme_id,e.beneficiary_id,d.moduleId,r.user.id,d.dueOn,d.instructions])).rows[0];
 if(!row)return reply.code(409).send({error:'Published programme module, future deadline and unique assignment required'});await audit(c,r,'mentoring.course_assigned',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/plans',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid,title:z.string().trim().min(2).max(200),objective:note,actions:note,indicator:note,baseline:note,target:note,dueOn:z.iso.date()}).parse(r.body);
 const e=(await c.query('SELECT id FROM enrolments WHERE organisation_id=$1 AND id=$2 AND ($3::boolean OR mentor_id=$4) FOR UPDATE',[r.tenant.id,d.enrolmentId,isAdmin(r),r.user.id])).rows[0];
 if(!e)return reply.code(404).send({error:'Assigned enrolment not found'});
 const row=(await c.query('INSERT INTO mentor_development_plans(organisation_id,enrolment_id,title,objective,actions,indicator,baseline,target,due_on,created_by) SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 WHERE $9::date>=current_date RETURNING *',[r.tenant.id,e.id,d.title,d.objective,d.actions,d.indicator,d.baseline,d.target,d.dueOn,r.user.id])).rows[0];
 if(!row)return reply.code(400).send({error:'Deadline cannot be in the past'});await audit(c,r,'mentoring.plan_created',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/plans/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['submitted','returned','completed','cancelled']),note,revision:z.number().int().positive()}).parse(r.body);
 const row=(await c.query(`UPDATE mentor_development_plans p SET status=$5,evidence=CASE WHEN $5='submitted' THEN $6 ELSE evidence END,feedback=CASE WHEN $5<>'submitted' THEN $6 ELSE feedback END,revision=p.revision+1,updated_at=now() FROM enrolments e WHERE p.enrolment_id=e.id AND p.organisation_id=e.organisation_id AND ${scope} AND p.id=$7 AND p.revision=$8 AND (($4='beneficiary' AND $5='submitted' AND p.status IN ('active','returned')) OR ($4<>'beneficiary' AND ((p.status='submitted' AND $5 IN ('returned','completed')) OR (p.status IN ('active','returned') AND $5='cancelled')))) RETURNING p.*`,[...args(r),d.status,d.note,uuid.parse(r.params.id),d.revision])).rows[0];
 if(!row)return reply.code(409).send({error:'Plan unavailable, changed or invalid transition'});await audit(c,r,'mentoring.plan_'+d.status,row.id);return row;
 }));
}
