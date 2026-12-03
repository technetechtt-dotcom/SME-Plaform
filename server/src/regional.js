import {z} from 'zod';
import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
import {riskSignals} from './regional-logic.js';
const root='/organisations/:orgId/regional',admin=allow('owner','admin'),member=allow('owner','admin','mentor','beneficiary');
const provinces=['Eastern Cape','Free State','Gauteng','KwaZulu-Natal','Limpopo','Mpumalanga','Northern Cape','North West','Western Cape','Other'];
const tx=(r,f)=>tenantTransaction(r.tenant.id,r.user.id,f);
const args=r=>[r.tenant.id,r.user.id,['owner','admin'].includes(r.tenant.role),r.tenant.role];
const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
export async function regionalRoutes(app){
 app.get(root,{preHandler:member},async r=>tx(r,async c=>{
 const a=args(r);
 const enrolments=(await c.query(`SELECT e.id,p.name AS programme_name,u.email,x.province FROM enrolments e JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id JOIN users u ON u.id=e.beneficiary_id LEFT JOIN enterprise_regions x ON x.enrolment_id=e.id AND x.organisation_id=e.organisation_id WHERE ${scope} ORDER BY p.name,u.email LIMIT 200`,a)).rows;
 const regions=a[2]?(await c.query(`SELECT x.province,count(DISTINCT e.beneficiary_id)::int AS participants,count(DISTINCT e.id)::int AS enrolments FROM enterprise_regions x JOIN enrolments e ON e.id=x.enrolment_id AND e.organisation_id=x.organisation_id WHERE x.organisation_id=$1 GROUP BY x.province HAVING count(DISTINCT e.beneficiary_id)>=5 ORDER BY x.province`,[a[0]])).rows:[];
 const observations=(await c.query(`SELECT e.id AS enrolment_id,o.revenue_cents,o.expenses_cents,o.employees,o.period FROM enrolments e JOIN LATERAL (SELECT revenue_cents,expenses_cents,employees,period FROM growth_observations g WHERE g.organisation_id=e.organisation_id AND g.enrolment_id=e.id AND g.evidence_level=2 ORDER BY period DESC LIMIT 2) o ON true WHERE ${scope} ORDER BY e.id,o.period DESC`,a)).rows;
 return {enrolments,regions,provinces,risks:enrolments.map(e=>({id:e.id,...riskSignals(observations.filter(o=>o.enrolment_id===e.id))}))};
 }));
 app.post(root+'/location',{preHandler:admin},async(r,reply)=>tx(r,async c=>{
 const d=z.object({enrolmentId:z.uuid(),province:z.enum(provinces)}).parse(r.body);
 const row=(await c.query('INSERT INTO enterprise_regions(organisation_id,enrolment_id,province) SELECT organisation_id,id,$3 FROM enrolments WHERE organisation_id=$1 AND id=$2 ON CONFLICT(organisation_id,enrolment_id) DO UPDATE SET province=EXCLUDED.province RETURNING *',[r.tenant.id,d.enrolmentId,d.province])).rows[0];
 if(!row)return reply.code(404).send({error:'Enrolment not found'});
 await c.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',[r.tenant.id,r.user.id,'regional.location_saved','enrolment',d.enrolmentId,{province:d.province}]);return row;
 }));
}
