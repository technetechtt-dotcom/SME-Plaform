import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { pool } from '../src/db.js';
import { hashPassword } from '../src/security.js';

const origin=process.env.WEB_ORIGIN||'http://localhost:5173';
const api='http://127.0.0.1:'+Number(process.env.PORT||4000)+'/api';
const suffix=randomUUID().slice(0,8);
const first='integration-a-'+suffix,other='integration-b-'+suffix;
const pwd='ThisIsATestPassword!2026';

async function call(path,{cookie,method='GET',body}={}){
 const res=await fetch(api+path,{
  method,
  headers:{Origin:origin,...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},
  ...(body?{body:JSON.stringify(body)}:{})
 });
 const data=await res.json().catch(()=>({}));
 return {status:res.status,data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
async function member(orgId,email,role){
 const hash=await hashPassword(pwd);
 const {rows}=await pool.query('INSERT INTO users(email,password_hash,verified_at) VALUES($1,$2,now()) RETURNING id',[email,hash]);
 await pool.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',[orgId,rows[0].id,role]);
 return rows[0].id;
}
async function main(){
 const organisations=await pool.query(`INSERT INTO organisations(name,slug,status) VALUES
  ($1,$2,'active'),($3,$4,'active') RETURNING id`,['Integration A',first,'Integration B',other]);
 const [a,b]=organisations.rows.map(r=>r.id);
 const adminEmail='admin-'+suffix+'@example.test';
 await member(a,adminEmail,'admin');
 const mentorEmail='mentor-'+suffix+'@example.test';
 const mentorId=await member(a,mentorEmail,'mentor');
 const smeEmail='sme-'+suffix+'@example.test';
 const smeId=await member(a,smeEmail,'beneficiary');
 const login=async email=>{
  const r=await call('/auth/login',{method:'POST',body:{email,password:pwd}});
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.ok(r.cookie);
  return r.cookie;
 };
 const admin=await login(adminEmail), mentor=await login(mentorEmail), sme=await login(smeEmail);
 // MFA is currently disabled: privileged sessions use tenant routes directly.
 assert.equal((await call('/auth/me',{cookie:admin})).data.mfa.required,false,'MFA not required while disabled');
 assert.equal((await call('/auth/mfa/setup',{cookie:admin,method:'POST',body:{password:pwd}})).status,404,'MFA enrolment unavailable while disabled');
 assert.equal((await call('/organisations/'+a+'/programmes',{cookie:admin})).status,200,'privileged session accepted without MFA');
 assert.equal((await call('/organisations/'+b+'/programmes',{cookie:admin})).status,403,'cross-tenant access denied');
 const created=await call('/organisations/'+a+'/programmes',{cookie:admin,method:'POST',body:{name:'Test programme',budgetCents:10000}});
 assert.equal(created.status,201,JSON.stringify(created.data));
 const id=created.data.id;
 assert.equal((await call('/organisations/'+a+'/programmes',{cookie:sme})).data.data.length,0,'draft hidden from beneficiary');
 assert.equal((await call('/organisations/'+a+'/programmes/'+id,{cookie:admin,method:'PATCH',body:{status:'published'}})).status,200);
 assert.equal((await call('/organisations/'+a+'/programmes',{cookie:sme})).data.data.length,1,'published programme visible');
 const application=await call('/organisations/'+a+'/applications',{cookie:sme,method:'POST',body:{programmeId:id,businessName:'Test SME'}});
 assert.equal(application.status,201,JSON.stringify(application.data));
 assert.equal((await call('/organisations/'+a+'/applications/'+application.data.id,{cookie:admin,method:'PATCH',body:{status:'approved'}})).status,200);
 assert.equal((await call('/organisations/'+a+'/applications/'+application.data.id,{cookie:admin,method:'PATCH',body:{status:'review'}})).status,409,'cannot rewind approved application');
 assert.equal((await call('/organisations/'+a+'/applications/'+application.data.id,{cookie:admin,method:'PATCH',body:{status:'enrolled'}})).status,200);
 assert.equal((await call('/organisations/'+a+'/enrolments',{cookie:sme})).data.data.length,1);
 assert.equal((await call('/organisations/'+a+'/enrolments',{cookie:mentor})).data.data.length,0);
 assert.equal((await call('/organisations/'+b+'/enrolments',{cookie:admin})).status,403);
 const root='/organisations/'+a;
 const enrol=(await call(root+'/enrolments',{cookie:admin})).data.data[0];
 assert.equal((await call(root+'/tasks',{cookie:mentor,method:'POST',body:{assigneeId:smeId,title:'Denied task'}})).status,403);
 assert.notEqual((await call(root+'/enrolments/'+enrol.id,{cookie:admin,method:'PATCH',body:{mentorId}})).status,200,'unappointed provider rejected');
 assert.equal((await call(root+'/providers/profile',{cookie:mentor,method:'POST',body:{providerType:'individual',displayName:'Integration provider',qualifications:'Test qualifications',expertise:'Test expertise'}})).status,200);
 assert.equal((await call(root+'/providers/profiles/'+mentorId,{cookie:admin,method:'PATCH',body:{verification:'verified',note:'Reviewed fixture',revision:1}})).status,200);
 const today=(await pool.query('SELECT current_date::text AS d')).rows[0].d;
 const appointment=await call(root+'/providers/appointments',{cookie:admin,method:'POST',body:{programmeId:id,providerId:mentorId,scope:'Test mentoring',deliverables:'Test reports',startsOn:today,endsOn:'2099-01-01',feeCents:50000}});
 assert.equal(appointment.status,201,JSON.stringify(appointment.data));
 assert.equal((await call(root+'/providers/appointments/'+appointment.data.id,{cookie:mentor,method:'PATCH',body:{status:'accepted'}})).status,200);
 assert.equal((await call(root+'/enrolments/'+enrol.id,{cookie:admin,method:'PATCH',body:{mentorId}})).status,200);
 const task=await call(root+'/tasks',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,assigneeId:smeId,title:'Verified task'}});
 assert.equal(task.status,201,JSON.stringify(task.data));
 assert.equal((await call(root+'/overview',{cookie:mentor})).data.metrics.open_tasks,'1');
 const taskPath=root+'/tasks/'+task.data.id;
 assert.equal((await call(taskPath,{cookie:sme,method:'PATCH',body:{status:'submitted'}})).status,400);
 assert.equal((await call(taskPath,{cookie:sme,method:'PATCH',body:{status:'submitted',note:'Evidence provided'}})).status,200);
 assert.equal((await call(taskPath,{cookie:mentor,method:'PATCH',body:{status:'returned'}})).status,400);
 assert.equal((await call(taskPath,{cookie:mentor,method:'PATCH',body:{status:'completed',note:'Reviewed'}})).status,200);
 const session=await call(root+'/sessions',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,mentorId,beneficiaryId:smeId,startsAt:new Date().toISOString()}});
 assert.equal(session.status,201,JSON.stringify(session.data));
 assert.equal((await call(root+'/sessions/'+session.data.id,{cookie:mentor,method:'PATCH',body:{status:'completed'}})).status,200);
 const observation=await call(root+'/growth-observations',{cookie:sme,method:'POST',body:{enrolmentId:enrol.id,period:'2026-01-01',kind:'baseline',revenueCents:10000,expensesCents:5000,employees:2}});
 assert.equal(observation.status,201,JSON.stringify(observation.data));
 assert.equal((await call(root+'/growth-observations/'+observation.data.id+'/review',{cookie:mentor,method:'PATCH',body:{note:'Reviewed records'}})).status,200);
 const doc=await call(root+'/documents',{cookie:sme,method:'POST',body:{filename:'test.pdf',mimeType:'application/pdf',content:Buffer.from('%PDF-1.4 synthetic CI fixture').toString('base64')}});
 assert.equal(doc.status,201,JSON.stringify(doc.data));
 async function makeEvidence(title){const m=await call(root+'/milestones',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,title,description:'Test evidence milestone'}});assert.equal(m.status,201,JSON.stringify(m.data));const ev=await call(root+'/milestone-evidence',{cookie:sme,method:'POST',body:{milestoneId:m.data.id,documentId:doc.data.id,note:'Synthetic evidence'}});assert.equal(ev.status,201,JSON.stringify(ev.data));assert.equal((await call(root+'/milestone-evidence/'+ev.data.id,{cookie:mentor,method:'PATCH',body:{status:'approved',note:'Test review'}})).status,200);return ev.data.id;}
 const evidenceId=await makeEvidence('First milestone'),secondEvidenceId=await makeEvidence('Second milestone');
 const signoff=await call('/organisations/'+a+'/signoffs',{cookie:mentor,method:'POST',body:{programmeId:id,evidenceId,amountCents:5000,conflictDeclaration:'no_known_conflict'}});
 assert.equal(signoff.status,201,JSON.stringify(signoff.data));
 const url='/organisations/'+a+'/signoffs/'+signoff.data.id+'/decision';
 assert.equal((await call(url,{cookie:mentor,method:'POST',body:{decision:'approved',conflictDeclaration:'no_known_conflict'}})).status,403,'mentor cannot approve');
 assert.equal((await call(url,{cookie:admin,method:'POST',body:{decision:'approved',conflictDeclaration:'no_known_conflict'}})).status,200,'admin approval');
 assert.equal((await call(url,{cookie:admin,method:'POST',body:{decision:'approved',conflictDeclaration:'no_known_conflict'}})).status,409,'duplicate approval rejected');
 const own=await call('/organisations/'+a+'/signoffs',{cookie:admin,method:'POST',body:{programmeId:id,evidenceId:secondEvidenceId,amountCents:500,conflictDeclaration:'no_known_conflict'}});
 assert.equal(own.status,201);
 assert.equal((await call('/organisations/'+a+'/signoffs/'+own.data.id+'/decision',{cookie:admin,method:'POST',body:{decision:'approved',conflictDeclaration:'no_known_conflict'}})).status,403,'maker cannot approve own signoff');
 const investorEmail='investor-'+suffix+'@example.test',governmentEmail='government-'+suffix+'@example.test';
 await member(a,investorEmail,'investor');await member(a,governmentEmail,'government');
 const investor=await login(investorEmail),government=await login(governmentEmail);
 for(const cookie of [investor,government])for(const resource of ['programmes','documents','growth-passport','tasks','overview'])assert.equal((await call(root+'/'+resource,{cookie})).status,403);
 const profile=await call(root+'/investment-profiles',{cookie:sme,method:'POST',body:{enrolmentId:enrol.id,summary:'Synthetic business profile',sector:'Technology',fundingCents:50000,publish:false}});
 assert.equal(profile.status,201,JSON.stringify(profile.data));
 assert.equal((await call(root+'/investment-profiles',{cookie:investor})).data.data.length,0);
 assert.equal((await call(root+'/investment-profiles',{cookie:sme,method:'POST',body:{enrolmentId:enrol.id,summary:'Synthetic business profile',sector:'Technology',fundingCents:50000,publish:true}})).status,201);
 assert.equal((await call(root+'/investment-profiles',{cookie:investor})).data.data.length,1);
 const interest=await call(root+'/investment-interests',{cookie:investor,method:'POST',body:{profileId:profile.data.id,message:'Synthetic expression of interest'}});
 assert.equal(interest.status,201,JSON.stringify(interest.data));
 assert.equal((await call(root+'/investment-interests/'+interest.data.id,{cookie:sme,method:'PATCH',body:{status:'accepted'}})).status,200);
 assert.equal((await call(root+'/investment-profiles/'+profile.data.id+'/withdraw',{cookie:sme,method:'PATCH',body:{}})).status,200);
 assert.equal((await call(root+'/investment-profiles',{cookie:investor})).data.data.length,0);
 assert.equal((await call(root+'/institutional-summary',{cookie:government})).data.enrolments,null);
 assert.equal((await call(root+'/institutional-summary',{cookie:investor})).status,403);
 assert.equal((await call('/organisations/'+b+'/investment-profiles',{cookie:investor})).status,403);
 const {rows}=await pool.query('SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_cents),0)::bigint AS total FROM ledger_entries WHERE organisation_id=$1',[a]);
 assert.equal(rows[0].count,1);
 assert.equal(BigInt(rows[0].total),5000n);

 // Document malware scanning and quarantine.
 const cleanDoc=await call('/organisations/'+a+'/documents',{cookie:sme,method:'POST',body:{filename:'accounts.txt',mimeType:'text/plain',contentBase64:Buffer.from('Management accounts').toString('base64')}});
 assert.equal(cleanDoc.status,201,JSON.stringify(cleanDoc.data));
 assert.equal(cleanDoc.data.scan_status,'clean');
 const infectedDoc=await call('/organisations/'+a+'/documents',{cookie:sme,method:'POST',body:{filename:'evil.txt',mimeType:'text/plain',contentBase64:Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*').toString('base64')}});
 assert.equal(infectedDoc.status,201);
 assert.equal(infectedDoc.data.scan_status,'infected');
 const blockedDownload=await fetch(api+'/organisations/'+a+'/documents/'+infectedDoc.data.id+'/download',{headers:{Cookie:sme}});
 assert.equal(blockedDownload.status,423,'infected documents cannot be downloaded');

 // Growth Passport publishing, granular sharing and public scope enforcement.
 const passport=await call('/organisations/'+a+'/passports',{cookie:sme,method:'POST',body:{businessName:'Test SME',sector:'Agri-processing',province:'Gauteng',employees:12,annualRevenueCents:250000000,fundingSoughtCents:50000000}});
 assert.equal(passport.status,201,JSON.stringify(passport.data));
 assert.equal((await call('/organisations/'+a+'/passports/'+passport.data.id,{cookie:sme,method:'PATCH',body:{status:'published'}})).status,200);
 const share=await call('/organisations/'+a+'/passports/'+passport.data.id+'/shares',{cookie:sme,method:'POST',body:{recipientEmail:'investor@example.test',scopes:['profile'],expiresInDays:7}});
 assert.equal(share.status,201,JSON.stringify(share.data));
 const publicView=await call('/public/passport/'+share.data.shareToken);
 assert.equal(publicView.status,200,JSON.stringify(publicView.data));
 assert.equal(publicView.data.businessName,'Test SME');
 assert.equal(publicView.data.financials,undefined,'unshared scopes must not leak');
 assert.equal((await call('/organisations/'+a+'/passports/'+passport.data.id+'/shares/'+share.data.id,{cookie:sme,method:'DELETE'})).status,200);
 assert.equal((await call('/public/passport/'+share.data.shareToken)).status,404,'revoked shares stop working');

 // Investor analytics and reporting.
 const analytics=await call('/organisations/'+a+'/investor/analytics',{cookie:admin});
 assert.equal(analytics.status,200,JSON.stringify(analytics.data));
 assert.ok(analytics.data.analytics.programmes>=1);
 const pdf=await fetch(api+'/organisations/'+a+'/investor/reports/pdf',{headers:{Cookie:admin,Origin:origin}});
 assert.equal(pdf.status,200);
 assert.match(pdf.headers.get('content-type')||'',/application\/pdf/);

 // Subscriptions, invoicing and privacy administration.
 const subscribed=await call('/organisations/'+a+'/subscription',{cookie:admin,method:'POST',body:{planCode:'starter'}});
 assert.equal(subscribed.status,201,JSON.stringify(subscribed.data));
 assert.ok(subscribed.data.invoice?.id,'subscription issues an invoice');
 const invoices=await call('/organisations/'+a+'/invoices',{cookie:admin});
 assert.ok(invoices.data.data.length>=1);
 const privacy=await call('/privacy/requests',{cookie:sme,method:'POST',body:{requestType:'access',details:'Integration check'}});
 assert.equal(privacy.status,201,JSON.stringify(privacy.data));

 // Expanded workspace authorization checks. These are actual HTTP requests.
 for(const resource of ['incubation','development','learning','graduation','curriculum','ecosystem','enterprise/esd','enterprise/operations','advisory','advisory/funding','advanced','regional']){
   assert.equal((await call('/organisations/'+b+'/'+resource,{cookie:admin})).status,403,resource+' foreign tenant');
   assert.equal((await call(root+'/'+resource,{cookie:investor})).status,403,resource+' investor denied');
 }
 for(const resource of ['incubation','development','learning','graduation','curriculum','ecosystem','enterprise/esd','advisory/funding','advanced','regional']){
   const response=await call(root+'/'+resource,{cookie:admin});assert.equal(response.status,200,resource+': '+JSON.stringify(response.data));
 }
 for(const resource of ['incubation','development','learning','graduation','curriculum','ecosystem','enterprise/operations','advisory','advanced','regional']){
   const response=await call(root+'/'+resource,{cookie:sme});assert.equal(response.status,200,resource+': '+JSON.stringify(response.data));
 }
 assert.equal((await call(root+'/enterprise/esd',{cookie:sme})).status,403);
 assert.equal((await call(root+'/enterprise/operations',{cookie:admin})).status,403);
 const mentorView=await call(root+'/mentoring',{cookie:mentor});assert.equal(mentorView.status,200,JSON.stringify(mentorView.data));assert.ok(mentorView.data.enrolments.some(e=>e.id===enrol.id));
 assert.equal((await call('/organisations/'+b+'/mentoring',{cookie:mentor})).status,403);
 assert.equal((await call(root+'/mentoring',{cookie:investor})).status,403);
 const course=await call(root+'/incubation/modules',{cookie:admin,method:'POST',body:{programmeId:id,title:'Market research',content:'Interview customers',pathway:'incubation',position:1}});assert.equal(course.status,201,JSON.stringify(course.data));
 assert.equal((await call(root+'/incubation/modules/'+course.data.id+'/publish',{cookie:admin,method:'PATCH',body:{}})).status,200);
 const assignment=await call(root+'/mentoring/assignments',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,moduleId:course.data.id,dueOn:'2099-01-01',instructions:'Complete interviews'}});assert.equal(assignment.status,201,JSON.stringify(assignment.data));
 const plan=await call(root+'/mentoring/plans',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,title:'Customer discovery',objective:'Validate demand',actions:'Interview customers',indicator:'Interview count',baseline:'0',target:'10',dueOn:'2099-01-01'}});assert.equal(plan.status,201,JSON.stringify(plan.data));
 assert.equal((await call(root+'/mentoring/plans/'+plan.data.id,{cookie:sme,method:'PATCH',body:{status:'completed',note:'Invalid self approval',revision:1}})).status,409);
 assert.equal((await call(root+'/mentoring/plans/'+plan.data.id,{cookie:sme,method:'PATCH',body:{status:'submitted',note:'Ten interviews completed',revision:1}})).status,200);
 assert.equal((await call(root+'/mentoring/plans/'+plan.data.id,{cookie:mentor,method:'PATCH',body:{status:'completed',note:'Evidence reviewed',revision:2}})).status,200);
 const inbox=await call(root+'/notifications',{cookie:sme});assert.equal(inbox.status,200,JSON.stringify(inbox.data));assert.ok(inbox.data.data.some(n=>n.title==='Course assigned'));
 const alert=inbox.data.data.find(n=>n.title==='Course assigned');assert.equal((await call(root+'/notifications/'+alert.id+'/read',{cookie:mentor,method:'PATCH',body:{}})).status,404);
 assert.equal((await call(root+'/notifications/'+alert.id+'/read',{cookie:sme,method:'PATCH',body:{}})).status,200);
 const second=await call(root+'/programmes',{cookie:admin,method:'POST',body:{name:'Second programme',budgetCents:10000}});assert.equal(second.status,201);
 await pool.query('INSERT INTO enrolments(organisation_id,programme_id,beneficiary_id) VALUES($1,$2,$3)',[a,second.data.id,smeId]);
 const otherEnrol=(await pool.query('SELECT id FROM enrolments WHERE programme_id=$1 AND beneficiary_id=$2',[second.data.id,smeId])).rows[0];
 assert.notEqual((await call(root+'/enrolments/'+otherEnrol.id,{cookie:admin,method:'PATCH',body:{mentorId}})).status,200);
 assert.equal((await call(root+'/tasks',{cookie:mentor,method:'POST',body:{enrolmentId:otherEnrol.id,assigneeId:smeId,title:'Forbidden second programme'}})).status,403);
 assert.equal((await call(root+'/programme-centre',{cookie:mentor})).data.enrolments.some(e=>e.id===otherEnrol.id),false);
 await pool.query("UPDATE provider_appointments SET starts_on=current_date-2,ends_on=current_date-1 WHERE id=$1",[appointment.data.id]);
 assert.equal((await call(root+'/enrolments',{cookie:mentor})).data.data.length,0,'expired appointment hides enrolments');
 assert.equal((await call(root+'/tasks',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,assigneeId:smeId,title:'Expired task'}})).status,403);
 await pool.query("UPDATE provider_appointments SET starts_on=current_date,ends_on='2099-01-01' WHERE id=$1",[appointment.data.id]);
 assert.equal((await call(root+'/providers/appointments/'+appointment.data.id,{cookie:admin,method:'PATCH',body:{status:'closed'}})).status,200);
 assert.equal((await call(root+'/enrolments',{cookie:mentor})).data.data.length,0,'closed appointment hides enrolments');
 assert.equal((await call(root+'/tasks',{cookie:mentor,method:'POST',body:{enrolmentId:enrol.id,assigneeId:smeId,title:'Closed task'}})).status,403);
 console.log('Integration checks passed: login, MFA disabled, tenant isolation, publication, applications, maker-checker, idempotency, document quarantine, passport sharing, investor reporting, billing and privacy');
}
try{await main();}catch(err){console.error(err);process.exitCode=1;}finally{await pool.end();}
