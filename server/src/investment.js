import {z} from 'zod';
import {pool,transaction} from './db.js';
import {allow} from './auth.js';
const uuid=z.uuid(), note=z.string().trim().min(3).max(5000);
async function audit(c,r,action,entity,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id) VALUES($1,$2,$3,$4,$5)',[r.tenant.id,r.user.id,action,entity,id]);}
export async function investmentRoutes(app){
 const base='/organisations/:orgId';
 app.get(base+'/investment-profiles',{preHandler:allow('owner','admin','beneficiary','investor')},async r=>{
 const {rows}=await pool.query(`SELECT i.id,i.enrolment_id,i.summary,i.sector,i.funding_cents,i.status,
 a.business_name,p.name AS programme_name,
 (SELECT count(*) FROM growth_observations o WHERE o.enrolment_id=e.id AND o.evidence_level=2) AS reviewed_observations,
 (SELECT count(*) FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id WHERE m.enrolment_id=e.id AND v.status='approved') AS approved_evidence,
 EXISTS(SELECT 1 FROM growth_observations o WHERE o.enrolment_id=e.id AND o.kind='baseline' AND o.evidence_level=2) AS reviewed_baseline,
 EXISTS(SELECT 1 FROM growth_observations o WHERE o.enrolment_id=e.id AND o.kind='followup' AND o.evidence_level=2) AS reviewed_followup
 FROM investment_profiles i JOIN enrolments e ON e.id=i.enrolment_id JOIN programmes p ON p.id=e.programme_id LEFT JOIN applications a ON a.id=e.application_id
 WHERE i.organisation_id=$1 AND ($3::boolean OR ($4='beneficiary' AND e.beneficiary_id=$2) OR ($4='investor' AND i.status='published')) ORDER BY i.updated_at DESC LIMIT 100`,[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role]);return {data:rows,methodology:'Evidence counts indicate record completeness, not investment suitability, return forecasts or recommendations.'};
 });
 app.post(base+'/investment-profiles',{preHandler:allow('beneficiary')},async(r,reply)=>{
 const d=z.object({enrolmentId:uuid,summary:note,sector:z.string().trim().min(2).max(100),fundingCents:z.number().int().positive().max(1000000000000),publish:z.boolean()}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[v]}=await c.query(`INSERT INTO investment_profiles(organisation_id,enrolment_id,summary,sector,funding_cents,status) SELECT $1,e.id,$4,$5,$6,$7 FROM enrolments e WHERE e.organisation_id=$1 AND e.id=$2 AND e.beneficiary_id=$3 ON CONFLICT(enrolment_id) DO UPDATE SET summary=EXCLUDED.summary,sector=EXCLUDED.sector,funding_cents=EXCLUDED.funding_cents,status=EXCLUDED.status,updated_at=now() RETURNING *`,[r.tenant.id,d.enrolmentId,r.user.id,d.summary,d.sector,d.fundingCents,d.publish?'published':'draft']);if(v)await audit(c,r,'investment.profile_saved','investment_profile',v.id);return v;});if(!row)return reply.code(404).send({error:'Your enrolment was not found'});return reply.code(201).send(row);
 });
 app.patch(base+'/investment-profiles/:id/withdraw',{preHandler:allow('beneficiary')},async(r,reply)=>{
 const row=await transaction(async c=>{const {rows:[v]}=await c.query("UPDATE investment_profiles i SET status='withdrawn',updated_at=now() FROM enrolments e WHERE i.organisation_id=$1 AND i.id=$2 AND e.id=i.enrolment_id AND e.beneficiary_id=$3 RETURNING i.*",[r.tenant.id,uuid.parse(r.params.id),r.user.id]);if(v)await audit(c,r,'investment.profile_withdrawn','investment_profile',v.id);return v;});if(!row)return reply.code(404).send({error:'Profile not found'});return row;
 });
 app.get(base+'/investment-interests',{preHandler:allow('owner','admin','beneficiary','investor')},async r=>{
 const {rows}=await pool.query(`SELECT x.id,x.profile_id,x.message,x.status,x.created_at,a.business_name FROM investment_interests x JOIN investment_profiles i ON i.id=x.profile_id JOIN enrolments e ON e.id=i.enrolment_id LEFT JOIN applications a ON a.id=e.application_id WHERE x.organisation_id=$1 AND ($3::boolean OR ($4='beneficiary' AND e.beneficiary_id=$2) OR ($4='investor' AND x.investor_id=$2)) ORDER BY x.created_at DESC LIMIT 100`,[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role]);return {data:rows};
 });
 app.post(base+'/investment-interests',{preHandler:allow('investor')},async(r,reply)=>{
 const d=z.object({profileId:uuid,message:note}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[v]}=await c.query(`INSERT INTO investment_interests(organisation_id,profile_id,investor_id,message) SELECT $1,i.id,$3,$4 FROM investment_profiles i WHERE i.organisation_id=$1 AND i.id=$2 AND i.status='published' RETURNING *`,[r.tenant.id,d.profileId,r.user.id,d.message]);if(v)await audit(c,r,'investment.interest_submitted','investment_interest',v.id);return v;});if(!row)return reply.code(404).send({error:'Published profile not found'});return reply.code(201).send(row);
 });
 app.patch(base+'/investment-interests/:id',{preHandler:allow('beneficiary','investor')},async(r,reply)=>{
 const d=z.object({status:z.enum(['accepted','declined','withdrawn'])}).parse(r.body);
 const row=await transaction(async c=>{const {rows:[v]}=await c.query(`UPDATE investment_interests x SET status=$4 FROM investment_profiles i JOIN enrolments e ON e.id=i.enrolment_id WHERE x.organisation_id=$1 AND x.id=$2 AND x.profile_id=i.id AND x.status='submitted' AND (($5='beneficiary' AND e.beneficiary_id=$3 AND $4 IN ('accepted','declined') AND i.status='published') OR ($5='investor' AND x.investor_id=$3 AND $4='withdrawn')) RETURNING x.*`,[r.tenant.id,uuid.parse(r.params.id),r.user.id,d.status,r.tenant.role]);if(v)await audit(c,r,'investment.interest_'+d.status,'investment_interest',v.id);return v;});if(!row)return reply.code(409).send({error:'Invalid or unavailable interest transition'});return row;
 });
 app.get(base+'/institutional-summary',{preHandler:allow('government','owner','admin')},async r=>{
 const {rows:[v]}=await pool.query(`SELECT count(DISTINCT p.id) AS programmes,count(DISTINCT e.id) AS enrolments FROM programmes p LEFT JOIN enrolments e ON e.programme_id=p.id WHERE p.organisation_id=$1 AND p.status='published'`,[r.tenant.id]);
 const sufficient=Number(v.enrolments)>=5;return {programmes:v.programmes,enrolments:sufficient?v.enrolments:null,methodology:'Organisation-scoped published programme counts; enrolment counts suppressed below five. Not unique businesses or verified jobs.'};
 });
}
