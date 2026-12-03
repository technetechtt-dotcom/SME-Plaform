import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {pool,transaction,tenantContext,bindTenant} from '../src/db.js';
try{
 const a=randomUUID(),b=randomUUID();
 await pool.query("INSERT INTO organisations(id,name,slug,status) VALUES($1,'RLS A',$3,'active'),($2,'RLS B',$4,'active')",[a,b,'rls-'+a,'rls-'+b]);
 await pool.query("INSERT INTO programmes(organisation_id,name) VALUES($1,'RLS programme A'),($2,'RLS programme B')",[a,b]);
 await tenantContext(async()=>{bindTenant(a);
  const result=await pool.query('SELECT organisation_id FROM programmes');
  assert.ok(result.rows.length);assert.ok(result.rows.every(r=>r.organisation_id===a));
  assert.equal((await pool.query('SELECT id FROM organisations WHERE id=$1',[b])).rowCount,0);
  await assert.rejects(pool.query("INSERT INTO programmes(organisation_id,name) VALUES($1,'Forbidden programme')",[b]),e=>e.code==='42501');
  await assert.rejects(pool.query('SELECT password_hash FROM users'),e=>e.code==='42501');
  for(const table of ["incubation_modules","incubation_submissions","enterprise_workbooks","incubation_graduations","alumni_followups","development_review","programme_events","programme_event_rsvps","learning_quizzes","learning_attempts","esd_cases","esd_records","business_customers","business_stock","business_transactions","enterprise_funding_opportunities","innovation_records","enterprise_regions"]){
   const result=await pool.query('SELECT organisation_id FROM '+table+' WHERE organisation_id=$1',[b]);
   assert.equal(result.rowCount,0,table+' cross-tenant read');
   const policy=await pool.query("SELECT relrowsecurity FROM pg_class WHERE oid=$1::regclass",[table]);
   assert.equal(policy.rows[0]?.relrowsecurity,true,table+' RLS enabled');
  }
  await transaction(async client=>{assert.equal((await client.query('SELECT current_user AS role')).rows[0].role,'edp_tenant');});
 });
 assert.equal((await pool.query('SELECT id FROM organisations WHERE id=$1',[b])).rowCount,1);
 console.log('RLS restricted-role isolation checks passed');
}finally{await pool.end();}
