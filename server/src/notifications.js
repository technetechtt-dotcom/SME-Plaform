import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
import {z} from 'zod';
const member=allow('owner','admin','mentor','beneficiary'),root='/organisations/:orgId/notifications';
export async function notificationRoutes(app){
 app.get(root,{preHandler:member},async r=>tenantTransaction(r.tenant.id,r.user.id,async c=>{
 const args=[r.tenant.id,r.user.id,r.tenant.role];
 // Generate durable, deduplicated alerts only from current authorised programme records.
 await c.query(`INSERT INTO user_notifications(organisation_id,user_id,dedupe_key,title,detail,destination)
 SELECT $1,$2,'task:'||t.id,'Task assigned',t.title,'tasks' FROM tasks t JOIN enrolments e ON e.id=t.enrolment_id AND e.organisation_id=t.organisation_id
 WHERE t.organisation_id=$1 AND $3='beneficiary' AND t.assignee_id=$2 AND t.status IN ('assigned','returned')
 UNION ALL SELECT $1,$2,'course:'||l.id,'Course assigned',m.title,'mentoring' FROM mentor_learning_assignments l JOIN incubation_modules m ON m.id=l.module_id AND m.organisation_id=l.organisation_id
 WHERE l.organisation_id=$1 AND $3='beneficiary' AND l.beneficiary_id=$2
 UNION ALL SELECT $1,$2,'task-deadline:'||t.id||':'||t.due_at::date,CASE WHEN t.due_at<now() THEN 'Overdue task' ELSE 'Upcoming task deadline' END,t.title,'tasks' FROM tasks t JOIN enrolments e ON e.id=t.enrolment_id AND e.organisation_id=t.organisation_id
 WHERE t.organisation_id=$1 AND t.status IN ('assigned','returned') AND t.due_at<=now()+interval '3 days' AND (($3='beneficiary' AND e.beneficiary_id=$2) OR (t.due_at<now() AND (($3='mentor' AND e.mentor_id=$2) OR $3 IN ('owner','admin'))))
 ON CONFLICT DO NOTHING`,args);
 const data=(await c.query("SELECT id,title,detail,destination,created_at,read_at FROM user_notifications WHERE organisation_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 100",args.slice(0,2))).rows;
 const unread=(await c.query("SELECT count(*)::int AS n FROM user_notifications WHERE organisation_id=$1 AND user_id=$2 AND read_at IS NULL",args.slice(0,2))).rows[0].n;
 return {data,unread};
 }));
 app.patch(root+'/:id/read',{preHandler:member},async(r,reply)=>tenantTransaction(r.tenant.id,r.user.id,async c=>{
 const row=(await c.query('UPDATE user_notifications SET read_at=COALESCE(read_at,now()) WHERE organisation_id=$1 AND user_id=$2 AND id=$3 RETURNING id',[r.tenant.id,r.user.id,z.uuid().parse(r.params.id)])).rows[0];if(!row)return reply.code(404).send({error:'Notification unavailable'});return row;
 }));
 app.post(root+'/read-all',{preHandler:member},async r=>tenantTransaction(r.tenant.id,r.user.id,async c=>{await c.query('UPDATE user_notifications SET read_at=now() WHERE organisation_id=$1 AND user_id=$2 AND read_at IS NULL',[r.tenant.id,r.user.id]);return {ok:true};}));
}
