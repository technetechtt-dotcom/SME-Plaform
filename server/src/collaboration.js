import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
import PDFDocument from 'pdfkit';
const root='/organisations/:orgId/collaboration',member=allow('owner','admin','mentor','beneficiary'),staff=allow('owner','admin','mentor'),admin=allow('owner','admin');
const uuid=z.uuid(),note=z.string().trim().min(1).max(4000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const isAdmin=r=>['owner','admin'].includes(r.tenant.role);
const args=r=>[r.tenant.id,r.user.id,isAdmin(r),r.tenant.role];
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'collaboration',id,{}]);}
async function scopedEnrolment(c,r,id){return (await c.query('SELECT e.* FROM enrolments e WHERE '+scope+' AND e.id=$5',[...args(r),id])).rows[0];}
export async function collaborationRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=args(r);
 const enrolments=(await c.query(`SELECT e.id,e.programme_id,e.mentor_id,e.beneficiary_id,p.name AS programme_name,u.email FROM enrolments e JOIN programmes p ON p.id=e.programme_id JOIN users u ON u.id=e.beneficiary_id WHERE ${scope} ORDER BY p.name,u.email`,a)).rows;
 const programmes=(await c.query(`SELECT p.id,p.name FROM programmes p WHERE p.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=p.id AND ${scope})) ORDER BY p.name`,a)).rows;
 const messages=(await c.query(`SELECT m.*,u.email AS sender_email FROM cohort_messages m JOIN users u ON u.id=m.sender_id WHERE m.organisation_id=$1 AND ((m.enrolment_id IS NULL AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=m.programme_id AND ${scope}))) OR (m.enrolment_id IS NOT NULL AND EXISTS(SELECT 1 FROM enrolments e WHERE e.id=m.enrolment_id AND ${scope}))) ORDER BY m.created_at DESC LIMIT 200`,a)).rows;
 const slots=(await c.query(`SELECT s.*,u.email AS mentor_email FROM mentoring_slots s JOIN users u ON u.id=s.mentor_id WHERE s.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND s.mentor_id=$2 AND EXISTS(SELECT 1 FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id JOIN memberships mm ON mm.organisation_id=a.organisation_id AND mm.user_id=a.provider_id WHERE a.organisation_id=s.organisation_id AND a.provider_id=s.mentor_id AND a.status='accepted' AND mm.active AND mm.role='mentor' AND p.status<>'archived' AND current_date BETWEEN a.starts_on AND a.ends_on AND s.starts_at::date>=a.starts_on AND s.ends_at::date<=a.ends_on AND (s.enrolment_id IS NULL OR EXISTS(SELECT 1 FROM enrolments e WHERE e.id=s.enrolment_id AND e.organisation_id=s.organisation_id AND e.programme_id=a.programme_id AND e.mentor_id=s.mentor_id)))) OR ($4='beneficiary' AND ((s.status='available' AND s.starts_at>now() AND EXISTS(SELECT 1 FROM enrolments e JOIN provider_appointments a ON a.organisation_id=e.organisation_id AND a.programme_id=e.programme_id AND a.provider_id=e.mentor_id WHERE e.mentor_id=s.mentor_id AND ${scope} AND a.status='accepted' AND current_date BETWEEN a.starts_on AND a.ends_on AND s.starts_at::date>=a.starts_on AND s.ends_at::date<=a.ends_on)) OR EXISTS(SELECT 1 FROM enrolments e WHERE e.id=s.enrolment_id AND ${scope})))) ORDER BY s.starts_at LIMIT 200`,a)).rows;
 const templates=(await c.query('SELECT * FROM development_plan_templates WHERE organisation_id=$1 AND $2::boolean ORDER BY title',[a[0],r.tenant.role!=='beneficiary'])).rows;
 const events=(await c.query(`SELECT v.* FROM programme_events v WHERE v.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=v.programme_id AND ${scope})) ORDER BY starts_at DESC LIMIT 100`,a)).rows;
 const attendance=(await c.query(`SELECT w.* FROM workshop_attendance w JOIN enrolments e ON e.organisation_id=w.organisation_id AND e.programme_id=w.programme_id AND e.beneficiary_id=w.beneficiary_id WHERE ${scope}`,a)).rows;
 const alerts=(await c.query(`SELECT l.id,e.id AS enrolment_id,m.title,l.due_on,'course' AS kind FROM mentor_learning_assignments l JOIN enrolments e ON e.organisation_id=l.organisation_id AND e.programme_id=l.programme_id AND e.beneficiary_id=l.beneficiary_id JOIN incubation_modules m ON m.id=l.module_id LEFT JOIN incubation_submissions s ON s.module_id=l.module_id AND s.beneficiary_id=l.beneficiary_id WHERE ${scope} AND l.due_on<=current_date+7 AND COALESCE(s.status,'assigned')<>'approved' UNION ALL SELECT p.id,e.id,p.title,p.due_on,'plan' FROM mentor_development_plans p JOIN enrolments e ON e.id=p.enrolment_id WHERE ${scope} AND p.due_on<=current_date+7 AND p.status NOT IN ('completed','cancelled') ORDER BY due_on`,a)).rows;
 return {enrolments,programmes,messages,slots,templates,events,attendance,alerts};
 }));
 app.post(root+'/messages',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({programmeId:uuid,enrolmentId:uuid.nullable(),body:note}).parse(r.body);
 const e=d.enrolmentId?await scopedEnrolment(c,r,d.enrolmentId):null;
 if(d.enrolmentId&&(!e||e.programme_id!==d.programmeId))return reply.code(403).send({error:'Conversation unavailable'});
 const p=(await c.query(`SELECT p.id FROM programmes p WHERE p.organisation_id=$1 AND p.id=$5 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=p.id AND ${scope}))`,[...args(r),d.programmeId])).rows[0];
 if(!p)return reply.code(403).send({error:'Cohort unavailable'});
 const row=(await c.query('INSERT INTO cohort_messages(organisation_id,programme_id,enrolment_id,sender_id,body) VALUES($1,$2,$3,$4,$5) RETURNING id',[r.tenant.id,d.programmeId,d.enrolmentId,r.user.id,d.body])).rows[0];await audit(c,r,'message.sent',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/templates',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
 const d=z.object({title:z.string().trim().min(2).max(200),objective:note,actions:note,indicator:note,baseline:note,target:note}).parse(r.body);
 const row=(await c.query('INSERT INTO development_plan_templates(organisation_id,title,objective,actions,indicator,baseline,target,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[r.tenant.id,d.title,d.objective,d.actions,d.indicator,d.baseline,d.target,r.user.id])).rows[0];await audit(c,r,'template.created',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/templates/:id/apply',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid,dueOn:z.iso.date()}).parse(r.body);
 if(!await scopedEnrolment(c,r,d.enrolmentId))return reply.code(403).send({error:'Enrolment unavailable'});
 const row=(await c.query('INSERT INTO mentor_development_plans(organisation_id,enrolment_id,title,objective,actions,indicator,baseline,target,due_on,created_by) SELECT organisation_id,$3,title,objective,actions,indicator,baseline,target,$4,$5 FROM development_plan_templates WHERE organisation_id=$1 AND id=$2 AND $4::date>=current_date RETURNING *',[r.tenant.id,uuid.parse(r.params.id),d.enrolmentId,d.dueOn,r.user.id])).rows[0];if(!row)return reply.code(409).send({error:'Template or date unavailable'});await audit(c,r,'template.applied',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/slots',{preHandler:allow('mentor')},async(r,reply)=>tx(r,async c=>{
 const d=z.object({startsAt:z.iso.datetime(),endsAt:z.iso.datetime()}).parse(r.body);
 if(Date.parse(d.startsAt)<=Date.now()||Date.parse(d.endsAt)<=Date.parse(d.startsAt))return reply.code(400).send({error:'Invalid future time range'});
 if(!(await c.query("SELECT 1 FROM provider_appointments WHERE organisation_id=$1 AND provider_id=$2 AND status='accepted' AND current_date BETWEEN starts_on AND ends_on AND $3::timestamptz::date>=starts_on AND $4::timestamptz::date<=ends_on",[r.tenant.id,r.user.id,d.startsAt,d.endsAt])).rowCount)return reply.code(403).send({error:'Active appointment covering the slot required'});
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[r.tenant.id+':'+r.user.id]);
 const row=(await c.query("INSERT INTO mentoring_slots(organisation_id,mentor_id,starts_at,ends_at) SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM mentoring_slots WHERE organisation_id=$1 AND mentor_id=$2 AND status<>'cancelled' AND starts_at<$4 AND ends_at>$3) RETURNING *",[r.tenant.id,r.user.id,d.startsAt,d.endsAt])).rows[0];
 if(!row)return reply.code(409).send({error:'Overlapping slot'});await audit(c,r,'slot.created',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/slots/:id/book',{preHandler:allow('beneficiary')},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid}).parse(r.body),e=await scopedEnrolment(c,r,d.enrolmentId);
 if(!e||!e.mentor_id)return reply.code(403).send({error:'Assigned mentor required'});
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[r.tenant.id+':beneficiary:'+r.user.id]);
 const row=(await c.query(`UPDATE mentoring_slots s SET status='booked',enrolment_id=$4 WHERE s.organisation_id=$1 AND s.id=$2 AND s.mentor_id=$3 AND s.status='available' AND s.starts_at>now() AND EXISTS(SELECT 1 FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id WHERE a.organisation_id=$1 AND a.provider_id=$3 AND a.programme_id=$6 AND a.status='accepted' AND p.status<>'archived' AND current_date BETWEEN a.starts_on AND a.ends_on AND s.starts_at::date>=a.starts_on AND s.ends_at::date<=a.ends_on) AND NOT EXISTS(SELECT 1 FROM mentoring_slots b JOIN enrolments e ON e.id=b.enrolment_id WHERE b.organisation_id=$1 AND e.beneficiary_id=$5 AND b.status='booked' AND b.starts_at<s.ends_at AND b.ends_at>s.starts_at) RETURNING s.*`,[r.tenant.id,uuid.parse(r.params.id),e.mentor_id,e.id,r.user.id,e.programme_id])).rows[0];
 if(!row)return reply.code(409).send({error:'Slot unavailable or overlapping booking'});await audit(c,r,'slot.booked',row.id);return row;
 }));
 app.patch(root+'/slots/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['cancelled','completed'])}).parse(r.body);
 const row=(await c.query(`UPDATE mentoring_slots s SET status=$5 WHERE s.organisation_id=$1 AND s.id=$6 AND (($5='cancelled' AND s.status IN ('available','booked') AND ($3::boolean OR ($4='mentor' AND s.mentor_id=$2 AND EXISTS(SELECT 1 FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id JOIN memberships mm ON mm.organisation_id=a.organisation_id AND mm.user_id=a.provider_id WHERE a.organisation_id=s.organisation_id AND a.provider_id=s.mentor_id AND a.status='accepted' AND mm.active AND mm.role='mentor' AND p.status<>'archived' AND current_date BETWEEN a.starts_on AND a.ends_on AND s.starts_at::date>=a.starts_on AND s.ends_at::date<=a.ends_on AND (s.enrolment_id IS NULL OR EXISTS(SELECT 1 FROM enrolments e WHERE e.id=s.enrolment_id AND e.organisation_id=s.organisation_id AND e.programme_id=a.programme_id AND e.mentor_id=s.mentor_id)))) OR ($4='beneficiary' AND s.status='booked' AND EXISTS(SELECT 1 FROM enrolments e WHERE e.id=s.enrolment_id AND e.beneficiary_id=$2)))) OR ($5='completed' AND s.status='booked' AND s.ends_at<=now() AND ($3::boolean OR ($4='mentor' AND s.mentor_id=$2 AND EXISTS(SELECT 1 FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id JOIN memberships mm ON mm.organisation_id=a.organisation_id AND mm.user_id=a.provider_id WHERE a.organisation_id=s.organisation_id AND a.provider_id=s.mentor_id AND a.status='accepted' AND mm.active AND mm.role='mentor' AND p.status<>'archived' AND current_date BETWEEN a.starts_on AND a.ends_on AND s.starts_at::date>=a.starts_on AND s.ends_at::date<=a.ends_on AND (s.enrolment_id IS NULL OR EXISTS(SELECT 1 FROM enrolments e WHERE e.id=s.enrolment_id AND e.organisation_id=s.organisation_id AND e.programme_id=a.programme_id AND e.mentor_id=s.mentor_id))))))) RETURNING s.*`,[...args(r),d.status,uuid.parse(r.params.id)])).rows[0];
 if(!row)return reply.code(409).send({error:'Invalid appointment transition'});await audit(c,r,'slot.'+d.status,row.id);return row;
 }));
 app.post(root+'/attendance',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:uuid,eventId:uuid,attended:z.boolean()}).parse(r.body),e=await scopedEnrolment(c,r,d.enrolmentId);
 if(!e)return reply.code(403).send({error:'Enrolment unavailable'});
 const row=(await c.query("INSERT INTO workshop_attendance(organisation_id,programme_id,event_id,beneficiary_id,recorded_by,attended) SELECT $1,$2,v.id,$3,$4,$5 FROM programme_events v WHERE v.organisation_id=$1 AND v.programme_id=$2 AND v.id=$6 AND v.status='scheduled' AND v.ends_at<=now() ON CONFLICT(event_id,beneficiary_id) DO UPDATE SET attended=EXCLUDED.attended,recorded_by=EXCLUDED.recorded_by,recorded_at=now() RETURNING *",[r.tenant.id,e.programme_id,e.beneficiary_id,r.user.id,d.attended,d.eventId])).rows[0];
 if(!row)return reply.code(409).send({error:'Completed programme event required'});await audit(c,r,'attendance.recorded',d.eventId);return row;
 }));
 app.get(root+'/reports/:id/pdf',{preHandler:member},async(r,reply)=>{
 const report=await tx(r,async c=>{
 const e=await scopedEnrolment(c,r,uuid.parse(r.params.id));if(!e)return null;
 const p=(await c.query('SELECT name FROM programmes WHERE id=$1',[e.programme_id])).rows[0];
 const plans=(await c.query('SELECT title,status,due_on FROM mentor_development_plans WHERE organisation_id=$1 AND enrolment_id=$2 ORDER BY due_on',[r.tenant.id,e.id])).rows;
 const courses=(await c.query("SELECT m.title,l.due_on,COALESCE(s.status,'assigned') AS status FROM mentor_learning_assignments l JOIN incubation_modules m ON m.id=l.module_id LEFT JOIN incubation_submissions s ON s.module_id=l.module_id AND s.beneficiary_id=l.beneficiary_id WHERE l.organisation_id=$1 AND l.programme_id=$2 AND l.beneficiary_id=$3",[r.tenant.id,e.programme_id,e.beneficiary_id])).rows;
 return {p,plans,courses};
 });if(!report)return reply.code(404).send({error:'Enrolment unavailable'});
 const doc=new PDFDocument({margin:48}),chunks=[];const done=new Promise((resolve,reject)=>{doc.on('data',x=>chunks.push(x));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
 doc.fontSize(22).text('Entrepreneur progress report');doc.fontSize(12).text(report.p.name).text('Generated '+new Date().toISOString().slice(0,10)).moveDown();for(const [heading,rows] of [['Development plans',report.plans],['Assigned courses',report.courses]]){doc.fontSize(16).text(heading).moveDown(.5);doc.fontSize(11);for(const x of rows)doc.text(x.title+' — '+x.status+' — due '+String(x.due_on).slice(0,10));if(!rows.length)doc.text('No records');doc.moveDown();}
 doc.end();return reply.header('Cache-Control','no-store').header('Content-Type','application/pdf').header('Content-Disposition','attachment; filename="entrepreneur-progress.pdf"').send(await done);
 });
}
