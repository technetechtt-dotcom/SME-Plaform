import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
export const templates={"agriculture":[["Market and seasonality","Identify buyers, seasonal demand and production risks. Produce a crop or product sales calendar."],["Production economics","Calculate unit costs, yields, spoilage and transport. Validate assumptions with supplier quotes."],["Food safety and market access","Identify applicable buyer and food safety requirements; obtain expert review."]],"technology":[["Customer discovery","Interview prospective users and document evidence of demand."],["Prototype validation","Define an MVP, test acceptance criteria and document findings."],["Commercialisation","Assess IP ownership, pricing and distribution with qualified advisors."]],"manufacturing":[["Production capacity","Map process steps and identify bottlenecks."],["Quality and safety","Identify applicable standards and create a quality control checklist."],["Unit economics","Estimate materials, labour, waste and overhead per unit."]],"mining":[["Supplier capability","Map buyer requirements and compare operational capability."],["Safety readiness","Identify site-specific requirements with a qualified safety professional."],["Tender preparation","Prepare cost estimates and evidence of capacity without assuming an award."]],"retail":[["Customer demand","Test customer segments and product mix."],["Inventory economics","Calculate stock turnover, gross margin and shrinkage."],["Sales channels","Test distribution channels and document results."]]};
const root='/organisations/:orgId/curriculum';
const admin=allow('owner','admin'),participant=allow('owner','admin','mentor','beneficiary'),uuid=z.uuid();
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'curriculum',id,{}]);}
export async function curriculumRoutes(app){
 app.get(root,{preHandler:participant},async r=>tx(r,async c=>{
 const a=[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
 const modules=(await c.query(`SELECT m.id,m.title,m.programme_id,m.published,m.media_url,p.name AS programme_name,q.id AS quiz_id,q.question,q.choices,at.passed,at.answer FROM incubation_modules m JOIN programmes p ON p.id=m.programme_id AND p.organisation_id=m.organisation_id LEFT JOIN learning_quizzes q ON q.module_id=m.id AND q.organisation_id=m.organisation_id LEFT JOIN learning_attempts at ON at.quiz_id=q.id AND at.beneficiary_id=$2 WHERE m.organisation_id=$1 AND ($3::boolean OR (m.published AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=m.organisation_id AND e.programme_id=m.programme_id AND (($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))))) ORDER BY p.name,m.position`,a)).rows;
 const programmes=(await c.query('SELECT id,name FROM programmes WHERE organisation_id=$1 AND $2::boolean ORDER BY name',[a[0],a[2]])).rows;
 return {modules,programmes,sectors:Object.keys(templates)};
 }));
 app.post(root+'/template',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({programmeId:uuid,sector:z.enum(Object.keys(templates))}).parse(r.body);
 const p=(await c.query('SELECT id FROM programmes WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[r.tenant.id,d.programmeId])).rows[0];
 if(!p)return reply.code(404).send({error:'Programme not found'});
 const check=(await c.query('SELECT EXISTS(SELECT 1 FROM incubation_graduations WHERE organisation_id=$1 AND programme_id=$2) AS locked,COALESCE((SELECT max(position) FROM incubation_modules WHERE organisation_id=$1 AND programme_id=$2),0)::int AS pos',[r.tenant.id,p.id])).rows[0];
 if(check.locked||check.pos+templates[d.sector].length>1000)return reply.code(409).send({error:'Curriculum locked or full'});
 for(const [index,[title,content]] of templates[d.sector].entries()){
 const m=(await c.query("INSERT INTO incubation_modules(organisation_id,programme_id,title,content,pathway,position) VALUES($1,$2,$3,$4,'incubation',$5) RETURNING id",[r.tenant.id,p.id,title,content,check.pos+index+1])).rows[0];await audit(c,r,'curriculum.template_module_created',m.id);}
 return reply.code(201).send({created:templates[d.sector].length});
 }));
 app.post(root+'/modules/:id/media',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({url:z.url().max(1000).refine(x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}})}).parse(r.body);
 const row=(await c.query('UPDATE incubation_modules SET media_url=$3,revision=revision+1 WHERE organisation_id=$1 AND id=$2 AND NOT published RETURNING id',[r.tenant.id,uuid.parse(r.params.id),d.url])).rows[0];
 if(!row)return reply.code(409).send({error:'Draft module required'});await audit(c,r,'curriculum.media_saved',row.id);return row;
 }));
 app.post(root+'/modules/:id/quiz',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({question:z.string().trim().min(2).max(1000),choices:z.array(z.string().trim().min(1).max(500)).length(4).refine(x=>new Set(x).size===4),correct:z.number().int().min(0).max(3)}).parse(r.body);
 const m=(await c.query('SELECT * FROM incubation_modules WHERE organisation_id=$1 AND id=$2 AND NOT published FOR UPDATE',[r.tenant.id,uuid.parse(r.params.id)])).rows[0];
 if(!m)return reply.code(409).send({error:'Draft module required'});
 const q=(await c.query('INSERT INTO learning_quizzes(organisation_id,programme_id,module_id,question,choices,correct) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id',[r.tenant.id,m.programme_id,m.id,d.question,JSON.stringify(d.choices),d.correct])).rows[0];
 if(!q)return reply.code(409).send({error:'Quiz already exists'});await audit(c,r,'curriculum.quiz_created',q.id);return reply.code(201).send(q);
 }));
 app.post(root+'/quizzes/:id/attempt',{preHandler:allow('beneficiary')},async(r,reply)=>tx(r,async c=>{
 const d=z.object({answer:z.number().int().min(0).max(3)}).parse(r.body);
 const a=(await c.query(`INSERT INTO learning_attempts(organisation_id,programme_id,quiz_id,beneficiary_id,answer,passed) SELECT q.organisation_id,q.programme_id,q.id,$3,$4,q.correct=$4 FROM learning_quizzes q JOIN incubation_modules m ON m.id=q.module_id AND m.organisation_id=q.organisation_id JOIN enrolments e ON e.organisation_id=q.organisation_id AND e.programme_id=q.programme_id AND e.beneficiary_id=$3 WHERE q.organisation_id=$1 AND q.id=$2 AND m.published ON CONFLICT DO NOTHING RETURNING id,passed`,[r.tenant.id,uuid.parse(r.params.id),r.user.id,d.answer])).rows[0];
 if(!a)return reply.code(409).send({error:'Quiz unavailable or already attempted'});await audit(c,r,'curriculum.quiz_attempted',a.id);return reply.code(201).send(a);
 }));
}
