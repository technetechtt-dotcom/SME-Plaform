import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
const base='/organisations/:orgId/development';
const participant=allow('owner','admin','mentor','beneficiary');
const uuid=z.uuid();
const note=z.string().trim().max(4000);
const score=z.number().int().min(0).max(5);
const cents=z.number().int().min(0).max(100000000000);
const canvas=z.object({partners:note,activities:note,resources:note,value:note,relationships:note,channels:note,segments:note,costs:note,revenue:note}).strict();
const diagnostic=z.object({market:score,finance:score,operations:score,compliance:score,team:score,digital:score,evidence:note}).strict();
const finance=z.object({opening:cents,revenue:cents,direct:cents,overhead:cents,investment:cents,financing:cents,notes:note}).strict();
const growth=z.object({objective:note,actions:note,indicator:note,baseline:note,target:note,due:z.iso.date()}).strict();
const forecast=z.object({opening:cents,sales:cents,costs:cents,overhead:cents,growth:z.number().int().min(-50).max(50),costGrowth:z.number().int().min(-50).max(50),notes:note}).strict();
const plan=z.object({summary:note,market:note,product:note,operations:note,team:note,finance:note,risks:note, milestones:note}).strict();
const pitch=z.object({problem:note,solution:note,market:note,traction:note,model:note,competition:note,team:note,ask:note}).strict();
const input=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('canvas'),payload:canvas,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('diagnostic'),payload:diagnostic,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('finance'),payload:finance,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('growth_plan'),payload:growth,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('forecast'),payload:forecast,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('business_plan'),payload:plan,revision:z.number().int().min(0)}),
 z.object({kind:z.literal('pitch'),payload:pitch,revision:z.number().int().min(0)})
]);
const tx=(r,fn)=>tenantTransaction(r.tenant.id,r.user.id,fn);
const args=r=>[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
export async function developmentRoutes(app){
 app.get(base,{preHandler:participant},async r=>tx(r,async c=>{
  const enrolments=(await c.query(`SELECT e.id,e.programme_id,e.beneficiary_id,p.name AS programme_name,u.email FROM enrolments e JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id JOIN users u ON u.id=e.beneficiary_id WHERE ${scope} ORDER BY p.name,u.email`,args(r))).rows;
  const workbooks=(await c.query(`SELECT w.* FROM enterprise_workbooks w JOIN enrolments e ON e.organisation_id=w.organisation_id AND e.programme_id=w.programme_id AND e.beneficiary_id=w.beneficiary_id WHERE ${scope} ORDER BY w.updated_at DESC`,args(r))).rows;
  return {enrolments,workbooks};
 }));
 app.post(base+'/:enrolmentId',{preHandler:allow('beneficiary')},async(r,reply)=>{
  const d=input.parse(r.body), id=uuid.parse(r.params.enrolmentId);
  const row=await tx(r,async c=>{
   const e=(await c.query('SELECT programme_id,beneficiary_id FROM enrolments WHERE id=$1 AND organisation_id=$2 AND beneficiary_id=$3 FOR UPDATE',[id,r.tenant.id,r.user.id])).rows[0];
   if(!e)return null;
   const params=[r.tenant.id,e.programme_id,e.beneficiary_id,d.kind,JSON.stringify(d.payload)];
   const q=d.revision===0?await c.query('INSERT INTO enterprise_workbooks(organisation_id,programme_id,beneficiary_id,kind,payload) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *',params):await c.query('UPDATE enterprise_workbooks SET payload=$5,revision=revision+1,updated_at=now() WHERE organisation_id=$1 AND programme_id=$2 AND beneficiary_id=$3 AND kind=$4 AND revision=$6 RETURNING *',[...params,d.revision]);
   if(q.rows[0])await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,'development.saved','enterprise_workbook',q.rows[0].id,{kind:d.kind,revision:q.rows[0].revision}]);
   return q.rows[0];
  });
  return row||reply.code(409).send({error:'Enrolment unavailable or workbook changed. Reload before saving.'});
 });
}
