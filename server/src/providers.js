import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const root='/organisations/:orgId/providers',admin=allow('owner','admin'),member=allow('owner','admin','mentor'),mentor=allow('mentor');
const uuid=z.uuid(),note=z.string().trim().min(1).max(4000),title=z.string().trim().min(2).max(200),cents=z.number().int().min(0).max(100000000000);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f),isAdmin=r=>['owner','admin'].includes(r.tenant.role);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'provider',id,{}]);}
export async function providerRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=[r.tenant.id,r.user.id,isAdmin(r)];
 const profiles=(await c.query('SELECT p.*,u.email FROM provider_profiles p JOIN users u ON u.id=p.user_id JOIN memberships m ON m.organisation_id=p.organisation_id AND m.user_id=p.user_id WHERE p.organisation_id=$1 AND m.active AND m.role=\'mentor\' AND ($3::boolean OR p.user_id=$2) ORDER BY p.display_name',a)).rows;
 const appointments=(await c.query('SELECT a.*,p.name AS programme_name FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id WHERE a.organisation_id=$1 AND ($3::boolean OR a.provider_id=$2) ORDER BY a.created_at DESC',a)).rows;
 const claims=(await c.query('SELECT c.* FROM provider_claims c JOIN provider_appointments a ON a.id=c.appointment_id AND a.organisation_id=c.organisation_id WHERE c.organisation_id=$1 AND ($3::boolean OR a.provider_id=$2) ORDER BY c.created_at DESC',a)).rows;
 const programmes=isAdmin(r)?(await c.query('SELECT id,name FROM programmes WHERE organisation_id=$1 AND status<>\'archived\' ORDER BY name',[a[0]])).rows:[];
 return {profiles,appointments,claims,programmes};
 }));
 app.post(root+'/profile',{preHandler:mentor},async(r,reply)=>tx(r,async c=>{
 const d=z.object({providerType:z.enum(['individual','company']),displayName:title,qualifications:note,expertise:note}).parse(r.body);
 const row=(await c.query("INSERT INTO provider_profiles(organisation_id,user_id,provider_type,display_name,qualifications,expertise) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(organisation_id,user_id) DO UPDATE SET provider_type=EXCLUDED.provider_type,display_name=EXCLUDED.display_name,qualifications=EXCLUDED.qualifications,expertise=EXCLUDED.expertise,verification='pending',verification_note='',revision=provider_profiles.revision+1 RETURNING *",[r.tenant.id,r.user.id,d.providerType,d.displayName,d.qualifications,d.expertise])).rows[0];await audit(c,r,'provider.profile_saved',r.user.id);return row;
 }));
 app.patch(root+'/profiles/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({verification:z.enum(['verified','returned']),note,revision:z.number().int().positive()}).parse(r.body),id=uuid.parse(r.params.id);
 const row=(await c.query("UPDATE provider_profiles SET verification=$3,verification_note=$4,revision=revision+1 WHERE organisation_id=$1 AND user_id=$2 AND revision=$5 AND verification='pending' RETURNING *",[r.tenant.id,id,d.verification,d.note,d.revision])).rows[0];
 if(!row)return reply.code(409).send({error:'Profile unavailable or changed'});await audit(c,r,'provider.profile_reviewed',id);return row;
 }));
 app.post(root+'/appointments',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({programmeId:uuid,providerId:uuid,scope:note,deliverables:note,startsOn:z.iso.date(),endsOn:z.iso.date(),feeCents:cents}).parse(r.body);
 const row=(await c.query("INSERT INTO provider_appointments(organisation_id,programme_id,provider_id,scope,deliverables,starts_on,ends_on,fee_cents,created_by) SELECT $1,p.id,v.user_id,$4,$5,$6,$7,$8,$9 FROM programmes p JOIN provider_profiles v ON v.organisation_id=p.organisation_id JOIN memberships m ON m.organisation_id=v.organisation_id AND m.user_id=v.user_id WHERE p.organisation_id=$1 AND p.id=$2 AND p.status<>'archived' AND v.user_id=$3 AND v.verification='verified' AND m.active AND m.role='mentor' AND $6::date>=current_date AND $7::date>=$6::date RETURNING *",[r.tenant.id,d.programmeId,d.providerId,d.scope,d.deliverables,d.startsOn,d.endsOn,d.feeCents,r.user.id])).rows[0];if(!row)return reply.code(409).send({error:'Verified active provider and valid programme dates required'});await audit(c,r,'provider.appointment_offered',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/appointments/:id',{preHandler:member},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['accepted','declined','closed'])}).parse(r.body);
 const row=(await c.query("UPDATE provider_appointments SET status=$3 WHERE organisation_id=$1 AND id=$2 AND (($4::boolean AND $3='closed' AND status IN ('offered','accepted')) OR (NOT $4::boolean AND provider_id=$5 AND status='offered' AND $3 IN ('accepted','declined') AND ends_on>=current_date)) RETURNING *",[r.tenant.id,uuid.parse(r.params.id),d.status,isAdmin(r),r.user.id])).rows[0];if(!row)return reply.code(409).send({error:'Appointment unavailable or invalid transition'});if(d.status==='closed')await c.query('UPDATE enrolments SET mentor_id=NULL WHERE organisation_id=$1 AND programme_id=$2 AND mentor_id=$3',[r.tenant.id,row.programme_id,row.provider_id]);await audit(c,r,'provider.appointment_'+d.status,row.id);return row;
 }));
 app.post(root+'/claims',{preHandler:mentor},async(r,reply)=>tx(r,async c=>{
 const d=z.object({appointmentId:uuid,invoiceReference:title,evidence:note,amountCents:cents.positive()}).parse(r.body);
 const a=(await c.query("SELECT * FROM provider_appointments WHERE organisation_id=$1 AND id=$2 AND provider_id=$3 AND status='accepted' AND starts_on<=current_date FOR UPDATE",[r.tenant.id,d.appointmentId,r.user.id])).rows[0];if(!a)return reply.code(403).send({error:'Accepted appointment required'});
 const total=(await c.query("SELECT COALESCE(sum(amount_cents),0)::text AS n FROM provider_claims WHERE appointment_id=$1 AND status<>'returned'",[a.id])).rows[0].n;
 if(BigInt(total)+BigInt(d.amountCents)>BigInt(a.fee_cents))return reply.code(409).send({error:'Claim exceeds appointment fee limit'});
 const row=(await c.query('INSERT INTO provider_claims(organisation_id,appointment_id,invoice_reference,evidence,amount_cents) VALUES($1,$2,$3,$4,$5) RETURNING *',[r.tenant.id,a.id,d.invoiceReference,d.evidence,d.amountCents])).rows[0];await audit(c,r,'provider.claim_submitted',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/claims/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['approved','returned','paid']),note}).parse(r.body);
 const row=(await c.query("UPDATE provider_claims SET status=$3,review_note=$4,reviewer_id=$5 WHERE organisation_id=$1 AND id=$2 AND ((status='submitted' AND $3 IN ('approved','returned')) OR (status='approved' AND $3='paid' AND reviewer_id<>$5)) RETURNING *",[r.tenant.id,uuid.parse(r.params.id),d.status,d.note,r.user.id])).rows[0];if(!row)return reply.code(409).send({error:'Invalid claim transition; payment recording requires a different reviewer'});await audit(c,r,'provider.claim_'+d.status,row.id);return row;
 }));
}
