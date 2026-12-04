import {allow} from './auth.js';
import {tenantTransaction} from './db.js';
export async function programmeCentreRoutes(app){
 app.get('/organisations/:orgId/programme-centre',{preHandler:allow('owner','admin','mentor','beneficiary')},async r=>tenantTransaction(r.tenant.id,r.user.id,async c=>{
 const admin=['owner','admin'].includes(r.tenant.role),args=[r.tenant.id,r.user.id,admin,r.tenant.role];
 const scope="e.organisation_id=$1 AND ($3::boolean OR ($4='mentor' AND e.mentor_id=$2) OR ($4='beneficiary' AND e.beneficiary_id=$2))";
 const programmes=(await c.query(`SELECT p.id,p.name,p.status,CASE WHEN $3::boolean THEN p.budget_cents ELSE NULL END AS budget_cents FROM programmes p WHERE p.organisation_id=$1 AND ($3::boolean OR EXISTS(SELECT 1 FROM enrolments e WHERE e.programme_id=p.id AND ${scope})) ORDER BY p.name`,args)).rows;
 const enrolments=(await c.query(`SELECT e.id,e.programme_id,e.beneficiary_id,u.email AS entrepreneur,mu.email AS provider,
 (SELECT count(*)::int FROM incubation_modules m WHERE m.organisation_id=e.organisation_id AND m.programme_id=e.programme_id AND m.published) AS modules,
 (SELECT count(*)::int FROM incubation_submissions s WHERE s.organisation_id=e.organisation_id AND s.programme_id=e.programme_id AND s.beneficiary_id=e.beneficiary_id AND s.status='approved') AS approved,
 (SELECT count(*)::int FROM tasks t WHERE t.enrolment_id=e.id AND t.status IN ('assigned','returned')) AS open_tasks,
 (SELECT count(*)::int FROM mentor_development_plans d WHERE d.enrolment_id=e.id AND d.status='completed') AS completed_plans,
 EXISTS(SELECT 1 FROM incubation_graduations g WHERE g.organisation_id=e.organisation_id AND g.programme_id=e.programme_id AND g.beneficiary_id=e.beneficiary_id AND g.revoked_at IS NULL) AS graduated
 FROM enrolments e JOIN users u ON u.id=e.beneficiary_id LEFT JOIN users mu ON mu.id=e.mentor_id WHERE ${scope} ORDER BY u.email`,args)).rows;
 const appointments=r.tenant.role==='beneficiary'?[]:(await c.query("SELECT a.id,a.programme_id,a.status,a.starts_on,a.ends_on,v.display_name FROM provider_appointments a JOIN provider_profiles v ON v.organisation_id=a.organisation_id AND v.user_id=a.provider_id WHERE a.organisation_id=$1 AND ($3::boolean OR a.provider_id=$2) ORDER BY a.starts_on DESC",[...args.slice(0,3)])).rows;
 return {programmes,enrolments,appointments};
 }));
}
