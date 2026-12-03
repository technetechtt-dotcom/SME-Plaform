import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
import {recommendations,rankOpportunities} from './advisory-logic.js';
const root='/organisations/:orgId/advisory',admin=allow('owner','admin'),member=allow('beneficiary');
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f),uuid=z.uuid();
const text=z.string().trim().min(2).max(4000);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'advisory',id,{}]);}
function providerConfigured(){return !!(process.env.LOCAL_AI_URL&&process.env.LOCAL_AI_MODEL);}
export async function advisoryRoutes(app){
 app.get(root+'/funding',{preHandler:admin},async r=>tx(r,async c=>({data:(await c.query('SELECT * FROM enterprise_funding_opportunities WHERE organisation_id=$1 ORDER BY created_at DESC LIMIT 200',[r.tenant.id])).rows})));
 app.post(root+'/funding',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({title:text.max(200),sector:text.max(100),requirements:text,sourceUrl:z.url().max(1000).refine(x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}}),deadline:z.iso.date()}).parse(r.body);
 const row=(await c.query('INSERT INTO enterprise_funding_opportunities(organisation_id,title,sector,requirements,source_url,deadline) SELECT $1,$2,$3,$4,$5,$6 WHERE $6::date>=current_date RETURNING *',[r.tenant.id,d.title,d.sector,d.requirements,d.sourceUrl,d.deadline])).rows[0];
 if(!row)return reply.code(400).send({error:'Deadline is in the past'});await audit(c,r,'funding.created',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/funding/:id',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({status:z.enum(['published','closed'])}).parse(r.body);
 const row=(await c.query("UPDATE enterprise_funding_opportunities SET status=$3 WHERE organisation_id=$1 AND id=$2 AND (($3='published' AND status='draft' AND deadline>=current_date) OR ($3='closed' AND status IN ('draft','published'))) RETURNING *",[r.tenant.id,uuid.parse(r.params.id),d.status])).rows[0];
 if(!row)return reply.code(409).send({error:'Invalid funding listing transition'});await audit(c,r,'funding.status_changed',row.id);return row;
 }));
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const enrolments=(await c.query('SELECT e.id,p.name FROM enrolments e JOIN programmes p ON p.id=e.programme_id WHERE e.organisation_id=$1 AND e.beneficiary_id=$2 ORDER BY p.name',[r.tenant.id,r.user.id])).rows;
 return {enrolments,aiConfigured:providerConfigured()};
 }));
 app.post(root+'/recommend',{preHandler:member},async(r,reply)=>{
 const d=z.object({enrolmentId:uuid,query:z.string().trim().min(3).max(500)}).parse(r.body);
 const result=await tx(r,async c=>{
 const e=(await c.query('SELECT programme_id FROM enrolments WHERE organisation_id=$1 AND id=$2 AND beneficiary_id=$3',[r.tenant.id,d.enrolmentId,r.user.id])).rows[0];if(!e)return null;
 const diagnostic=(await c.query("SELECT payload FROM enterprise_workbooks WHERE organisation_id=$1 AND programme_id=$2 AND beneficiary_id=$3 AND kind='diagnostic'",[r.tenant.id,e.programme_id,r.user.id])).rows[0]?.payload;
 const funding=(await c.query("SELECT id,title,sector,requirements,source_url,deadline FROM enterprise_funding_opportunities WHERE organisation_id=$1 AND status='published' AND deadline>=current_date ORDER BY deadline LIMIT 200",[r.tenant.id])).rows;
 const procurement=(await c.query("SELECT o.id,o.title,o.requirements,o.deadline,d.display_name FROM ecosystem_opportunities o JOIN ecosystem_directory d ON d.organisation_id=o.organisation_id AND d.published WHERE o.status='published' AND o.deadline>=current_date AND o.organisation_id<>$1 ORDER BY o.deadline LIMIT 200",[r.tenant.id])).rows;
 return {recommendations:recommendations(diagnostic),funding:rankOpportunities(funding,d.query),procurement:rankOpportunities(procurement,d.query),method:'Deterministic keyword matching and self-assessment rules; not eligibility or funding decisions.'};
 });return result||reply.code(404).send({error:'Your enrolment was not found'});
 });
 app.post(root+'/mentor',{preHandler:member,config:{rateLimit:{max:6,timeWindow:'1 minute'}}},async(r,reply)=>{
 const d=z.object({question:text,consent:z.literal(true)}).parse(r.body);
 if(!providerConfigured())return reply.code(503).send({error:'AI mentor is not configured. Use the rule-based development recommendations.'});
 // Explicit administrator-configured Ollama-compatible endpoint. No private records are attached.
 try{
 const url=new URL('/api/chat',process.env.LOCAL_AI_URL);
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw Error('Invalid provider');
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(25000),body:JSON.stringify({model:process.env.LOCAL_AI_MODEL,stream:false,options:{num_predict:600},messages:[{role:'system',content:'You are a business development learning assistant. Give practical, cautious guidance, clearly state assumptions, never claim funding eligibility or legal compliance, and recommend qualified human review for consequential decisions. Do not request private information.'},{role:'user',content:d.question}]})});
 if(!response.ok)throw Error('Provider unavailable');const result=await response.json();const answer=result?.message?.content;if(typeof answer!=='string'||!answer.trim())throw Error('Empty response');return {answer:answer.slice(0,12000),method:'Configured language model; unverified guidance'};
 }catch{return reply.code(503).send({error:'AI mentor temporarily unavailable'});}
 });
}
