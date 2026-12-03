import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const root='/organisations/:orgId/course-design',admin=allow('owner','admin'),member=allow('owner','admin','mentor','beneficiary');
const uuid=z.uuid(),title=z.string().trim().min(2).max(200),content=z.string().trim().min(1).max(20000),pathway=z.enum(['ideation','incubation','acceleration','enterprise','supplier']);
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const isAdmin=r=>['owner','admin'].includes(r.tenant.role);
async function audit(c,r,action,id){await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,action,'course_design',id,{}]);}
async function lockProgramme(c,org,id){const p=(await c.query('SELECT id FROM programmes WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];if(!p)return false;return !(await c.query('SELECT 1 FROM incubation_graduations WHERE organisation_id=$1 AND programme_id=$2 LIMIT 1',[org,id])).rowCount;}
export async function courseDesignRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=[r.tenant.id,r.user.id,isAdmin(r),r.tenant.role];
 const programmes=(await c.query(`SELECT p.id,p.name,COALESCE(l.sequential,false) AS sequential,COALESCE(l.require_plans,false) AS require_plans,COALESCE(l.require_assessments,false) AS require_assessments FROM programmes p LEFT JOIN programme_learning_rules l ON l.organisation_id=p.organisation_id AND l.programme_id=p.id WHERE p.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=p.organisation_id AND e.programme_id=p.id AND (($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2)))) ORDER BY p.name`,a)).rows;
 const modules=(await c.query(`SELECT m.id,m.programme_id,m.title,m.position,m.published,m.revision,a.id AS assessment_id,a.pass_mark,CASE WHEN a.id IS NULL THEN NULL ELSE (SELECT jsonb_agg(q.value-'correct' ORDER BY q.ordinality) FROM jsonb_array_elements(a.questions) WITH ORDINALITY q(value,ordinality)) END AS questions,(SELECT max(x.score) FROM module_assessment_results x WHERE x.assessment_id=a.id AND x.beneficiary_id=$2) AS best_score FROM incubation_modules m LEFT JOIN module_assessments a ON a.module_id=m.id AND a.organisation_id=m.organisation_id WHERE m.organisation_id=$1 AND ($3::boolean OR (m.published AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=m.organisation_id AND e.programme_id=m.programme_id AND (($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))))) ORDER BY m.position`,a)).rows;
 const library=isAdmin(r)?(await c.query('SELECT * FROM course_library WHERE organisation_id=$1 ORDER BY title',[a[0]])).rows:[];
 return {programmes,modules,library};
 }));
 app.post(root+'/library',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({title,content,pathway}).parse(r.body);
 const row=(await c.query('INSERT INTO course_library(organisation_id,title,content,pathway) VALUES($1,$2,$3,$4) RETURNING *',[r.tenant.id,d.title,d.content,d.pathway])).rows[0];await audit(c,r,'library.created',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/library/:id/import',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({programmeId:uuid}).parse(r.body),org=r.tenant.id;
 if(!await lockProgramme(c,org,d.programmeId))return reply.code(409).send({error:'Programme unavailable or graduation exists'});
 const pos=(await c.query('SELECT COALESCE(max(position),0)::int AS n FROM incubation_modules WHERE organisation_id=$1 AND programme_id=$2',[org,d.programmeId])).rows[0].n+1;
 if(pos>1000)return reply.code(409).send({error:'Curriculum full'});
 const row=(await c.query('INSERT INTO incubation_modules(organisation_id,programme_id,title,content,pathway,position) SELECT organisation_id,$3,title,content,pathway,$4 FROM course_library WHERE organisation_id=$1 AND id=$2 RETURNING *',[org,uuid.parse(r.params.id),d.programmeId,pos])).rows[0];if(!row)return reply.code(404).send({error:'Library course not found'});await audit(c,r,'library.imported',row.id);return reply.code(201).send(row);
 }));
 app.patch(root+'/programmes/:id/order',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({ids:z.array(uuid).min(1).max(1000).refine(x=>new Set(x).size===x.length),expected:z.array(uuid).min(1).max(1000)}).parse(r.body),org=r.tenant.id,id=uuid.parse(r.params.id);
 if(!await lockProgramme(c,org,id))return reply.code(409).send({error:'Programme unavailable or graduation exists'});
 const rows=(await c.query('SELECT id,published FROM incubation_modules WHERE organisation_id=$1 AND programme_id=$2 ORDER BY position FOR UPDATE',[org,id])).rows;
 if(rows.some(x=>x.published)||JSON.stringify(rows.map(x=>x.id))!==JSON.stringify(d.expected)||rows.length!==d.ids.length||d.ids.some(x=>!rows.some(y=>y.id===x)))return reply.code(409).send({error:'Only an unchanged, entirely draft curriculum can be reordered'});
 await c.query('SET CONSTRAINTS incubation_position_unique DEFERRED');
 await c.query('UPDATE incubation_modules m SET position=o.ordinality::int,revision=revision+1 FROM unnest($3::uuid[]) WITH ORDINALITY o(id,ordinality) WHERE m.organisation_id=$1 AND m.programme_id=$2 AND m.id=o.id',[org,id,d.ids]);
 await audit(c,r,'curriculum.reordered',id);return {ok:true};
 }));
 app.patch(root+'/programmes/:id/rules',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({sequential:z.boolean(),requirePlans:z.boolean(),requireAssessments:z.boolean()}).parse(r.body),org=r.tenant.id,id=uuid.parse(r.params.id);
 if(!await lockProgramme(c,org,id)||(await c.query('SELECT 1 FROM incubation_modules WHERE organisation_id=$1 AND programme_id=$2 AND published LIMIT 1',[org,id])).rowCount)return reply.code(409).send({error:'Configure requirements before publishing modules'});
 await c.query('INSERT INTO programme_learning_rules(organisation_id,programme_id,sequential,require_plans,require_assessments) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organisation_id,programme_id) DO UPDATE SET sequential=EXCLUDED.sequential,require_plans=EXCLUDED.require_plans,require_assessments=EXCLUDED.require_assessments',[org,id,d.sequential,d.requirePlans,d.requireAssessments]);await audit(c,r,'curriculum.rules_saved',id);return {ok:true};
 }));
 app.post(root+'/modules/:id/assessment',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({passMark:z.number().int().min(1).max(100),questions:z.array(z.object({question:title,choices:z.array(z.string().trim().min(1).max(500)).length(4).refine(x=>new Set(x).size===4),correct:z.number().int().min(0).max(3)})).min(2).max(30)}).parse(r.body);
 const m=(await c.query('SELECT * FROM incubation_modules WHERE organisation_id=$1 AND id=$2 AND NOT published FOR UPDATE',[r.tenant.id,uuid.parse(r.params.id)])).rows[0];
 if(!m)return reply.code(409).send({error:'Draft module required'});
 const row=(await c.query('INSERT INTO module_assessments(organisation_id,programme_id,module_id,questions,pass_mark) VALUES($1,$2,$3,$4,$5) ON CONFLICT(module_id) DO NOTHING RETURNING id',[r.tenant.id,m.programme_id,m.id,JSON.stringify(d.questions),d.passMark])).rows[0];if(!row)return reply.code(409).send({error:'Assessment already configured'});await audit(c,r,'assessment.created',row.id);return reply.code(201).send(row);
 }));
 app.post(root+'/assessments/:id/attempt',{preHandler:allow('beneficiary')},async(r,reply)=>tx(r,async c=>{
 const d=z.object({answers:z.array(z.number().int().min(0).max(3)).min(2).max(30)}).parse(r.body);
 const row=(await c.query(`SELECT a.* FROM module_assessments a JOIN incubation_modules m ON m.id=a.module_id AND m.organisation_id=a.organisation_id JOIN enrolments e ON e.organisation_id=a.organisation_id AND e.programme_id=a.programme_id AND e.beneficiary_id=$3 WHERE a.organisation_id=$1 AND a.id=$2 AND m.published AND NOT EXISTS(SELECT 1 FROM programme_learning_rules l JOIN incubation_modules prior ON prior.organisation_id=l.organisation_id AND prior.programme_id=l.programme_id WHERE l.organisation_id=m.organisation_id AND l.programme_id=m.programme_id AND l.sequential AND prior.position<m.position AND NOT EXISTS(SELECT 1 FROM incubation_submissions s WHERE s.module_id=prior.id AND s.beneficiary_id=$3 AND s.status='approved')) FOR UPDATE OF e`,[r.tenant.id,uuid.parse(r.params.id),r.user.id])).rows[0];
 if(!row||row.questions.length!==d.answers.length)return reply.code(400).send({error:'Assessment unavailable or answer count invalid'});
 const count=(await c.query('SELECT count(*)::int AS n FROM module_assessment_results WHERE assessment_id=$1 AND beneficiary_id=$2',[row.id,r.user.id])).rows[0].n;if(count>=5)return reply.code(409).send({error:'Five attempts used'});
 const score=Math.floor(100*row.questions.filter((q,i)=>q.correct===d.answers[i]).length/row.questions.length);
 const result=(await c.query('INSERT INTO module_assessment_results(organisation_id,programme_id,assessment_id,beneficiary_id,score,passed) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,score,passed',[r.tenant.id,row.programme_id,row.id,r.user.id,score,score>=row.pass_mark])).rows[0];await audit(c,r,'assessment.attempted',result.id);return reply.code(201).send(result);
 }));
}
