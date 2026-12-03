import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
import PDFDocument from 'pdfkit';
const base='/organisations/:orgId/learning';
const participant=allow('owner','admin','mentor','beneficiary'),staff=allow('owner','admin','mentor'),admin=allow('owner','admin');
const uuid=z.uuid(),note=z.string().trim().min(1).max(4000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const args=r=>[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'learning',id,{}]);}
export async function learningRoutes(app){
 app.get(base,{preHandler:participant},async r=>tx(r,async c=>{
  const a=args(r);
  const programmes=(await c.query(`SELECT p.id,p.name FROM programmes p WHERE p.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=p.id AND ${scope})) ORDER BY p.name`,a)).rows;
  const events=(await c.query(`SELECT v.*,EXISTS(SELECT 1 FROM programme_event_rsvps x WHERE x.event_id=v.id AND x.beneficiary_id=$2) AS attending FROM programme_events v WHERE v.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=v.programme_id AND ${scope})) ORDER BY starts_at`,a)).rows;
  const workbooks=(await c.query(`SELECT w.id,w.kind,w.revision,w.payload,p.name AS programme_name,u.email,rv.decision,rv.feedback FROM enterprise_workbooks w JOIN enrolments e ON e.organisation_id=w.organisation_id AND e.programme_id=w.programme_id AND e.beneficiary_id=w.beneficiary_id JOIN programmes p ON p.id=e.programme_id JOIN users u ON u.id=e.beneficiary_id LEFT JOIN development_review rv ON rv.workbook_id=w.id AND rv.revision=w.revision AND rv.organisation_id=w.organisation_id WHERE ${scope} ORDER BY w.updated_at DESC`,a)).rows;
  return {programmes,events,workbooks};
 }));
 app.post(base+'/events',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const d=z.object({programmeId:uuid,title:z.string().trim().min(2).max(200),description:note,startsAt:z.iso.datetime({offset:true}),endsAt:z.iso.datetime({offset:true}),venue:z.string().trim().min(1).max(500)}).parse(r.body);
  if(Date.parse(d.endsAt)<=Date.parse(d.startsAt)||Date.parse(d.startsAt)<=Date.now())return reply.code(400).send({error:'Choose a future event with a valid end time'});
  const v=(await c.query('INSERT INTO programme_events(organisation_id,programme_id,title,description,starts_at,ends_at,venue) SELECT $1,id,$3,$4,$5,$6,$7 FROM programmes WHERE organisation_id=$1 AND id=$2 RETURNING *',[r.tenant.id,d.programmeId,d.title,d.description,d.startsAt,d.endsAt,d.venue])).rows[0];
  if(!v)return reply.code(404).send({error:'Programme not found'});await audit(c,r,'event.created',v.id);return reply.code(201).send(v);
 }));
 app.patch(base+'/events/:id/cancel',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
  const v=(await c.query("UPDATE programme_events SET status='cancelled' WHERE organisation_id=$1 AND id=$2 AND status='scheduled' RETURNING *",[r.tenant.id,uuid.parse(r.params.id)])).rows[0];
  if(!v)return reply.code(409).send({error:'Scheduled event not found'});await audit(c,r,'event.cancelled',v.id);return v;
 }));
 app.post(base+'/events/:id/rsvp',{preHandler:allow('beneficiary')},async(r,reply)=>tx(r,async c=>{
  const d=z.object({attending:z.boolean()}).parse(r.body),id=uuid.parse(r.params.id);
  const v=(await c.query("SELECT v.* FROM programme_events v JOIN enrolments e ON e.organisation_id=v.organisation_id AND e.programme_id=v.programme_id AND e.beneficiary_id=$3 WHERE v.organisation_id=$1 AND v.id=$2 AND v.status='scheduled' AND v.starts_at>now() FOR UPDATE OF v",[r.tenant.id,id,r.user.id])).rows[0];
  if(!v)return reply.code(409).send({error:'Event unavailable'});
  if(d.attending)await c.query('INSERT INTO programme_event_rsvps(organisation_id,programme_id,event_id,beneficiary_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[r.tenant.id,v.programme_id,id,r.user.id]);
  else await c.query('DELETE FROM programme_event_rsvps WHERE organisation_id=$1 AND event_id=$2 AND beneficiary_id=$3',[r.tenant.id,id,r.user.id]);
  await audit(c,r,'event.rsvp',id);return {ok:true};
 }));
 app.post(base+'/workbooks/:id/review',{preHandler:staff},async(r,reply)=>tx(r,async c=>{
  const d=z.object({revision:z.number().int().positive(),decision:z.enum(['approved','returned']),feedback:note}).parse(r.body);
  const w=(await c.query(`SELECT w.id,w.revision FROM enterprise_workbooks w JOIN enrolments e ON e.organisation_id=w.organisation_id AND e.programme_id=w.programme_id AND e.beneficiary_id=w.beneficiary_id WHERE w.organisation_id=$1 AND w.id=$2 AND ($3::boolean OR e.mentor_id=$4) FOR UPDATE OF w`,[r.tenant.id,uuid.parse(r.params.id),args(r)[2],r.user.id])).rows[0];
  if(!w||w.revision!==d.revision)return reply.code(409).send({error:'Workbook unavailable or revision changed'});
  const v=(await c.query('INSERT INTO development_review(organisation_id,workbook_id,revision,reviewer_id,decision,feedback) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *',[r.tenant.id,w.id,d.revision,r.user.id,d.decision,d.feedback])).rows[0];
  if(!v)return reply.code(409).send({error:'This revision has already been reviewed'});await audit(c,r,'workbook.reviewed',v.id);return reply.code(201).send(v);
 }));
 app.get(base+'/certificates/:id/pdf',{preHandler:participant},async(r,reply)=>{
  const a=args(r);
  const g=await tx(r,async c=>(await c.query(`SELECT g.*,u.email,o.name AS issuer FROM incubation_graduations g JOIN enrolments e ON e.organisation_id=g.organisation_id AND e.programme_id=g.programme_id AND e.beneficiary_id=g.beneficiary_id JOIN users u ON u.id=g.beneficiary_id JOIN organisations o ON o.id=g.organisation_id WHERE ${scope} AND g.id=$5 AND g.revoked_at IS NULL`,[...a,uuid.parse(r.params.id)])).rows[0]);
  if(!g)return reply.code(404).send({error:'Active certificate not found'});
  const doc=new PDFDocument({size:'A4',layout:'landscape',margin:60}),chunks=[];
  const done=new Promise((resolve,reject)=>{doc.on('data',x=>chunks.push(x));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);});
  doc.rect(24,24,doc.page.width-48,doc.page.height-48).lineWidth(2).stroke('#173b54');
  doc.fontSize(16).fillColor('#173b54').text(g.issuer,{align:'center'}).moveDown(2);
  doc.fontSize(34).text('Certificate of programme completion',{align:'center'}).moveDown();
  doc.fontSize(16).fillColor('#333333').text('Presented to',{align:'center'}).moveDown(.5);
  doc.fontSize(24).text(g.email,{align:'center'}).moveDown();
  doc.fontSize(18).text(g.programme_name,{align:'center'}).moveDown();
  doc.fontSize(12).text('Approved modules: '+g.module_count+'  |  Issued: '+new Date(g.issued_at).toISOString().slice(0,10),{align:'center'}).moveDown();
  doc.fontSize(10).text('Record ID: '+g.id,{align:'center'}).text('Verify at: '+(process.env.WEB_ORIGIN || 'http://localhost:5173')+'/verify-certificate',{align:'center'}).text('Institution-issued completion record; not an accredited qualification.',{align:'center'});
  doc.end();return reply.header('Content-Type','application/pdf').header('Content-Disposition','attachment; filename="completion-'+g.id+'.pdf"').send(await done);
 });
}
