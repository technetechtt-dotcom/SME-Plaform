import { z } from 'zod';
import { pool, transaction } from './db.js';
import { allow, requireTenant } from './auth.js';
import { token, digest, newTokenExpiry, normaliseEmail } from './security.js';
import { sendLink } from './email.js';

const uuid=z.uuid();
const page=z.coerce.number().int().min(1).max(100000).default(1);
const limit=z.coerce.number().int().min(1).max(100).default(20);
const requireAdmin=allow('owner','admin');
const requireStaff=allow('owner','admin','mentor');
const nonempty=z.string().trim().min(2).max(200);

async function audit(client,request,action,entity,id,details={}) {
  await client.query('INSERT INTO audit_events(organisation_id,actor_id,action,entity,entity_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
    [request.tenant.id,request.user.id,action,entity,id,details]);
}
function paging(request) {
  const q=z.object({page,limit,search:z.string().trim().max(100).default('')}).parse(request.query||{});
  return { ...q,offset:(q.page-1)*q.limit };
}
export async function tenantRoutes(app) {
  app.get('/organisations/:orgId/overview',{preHandler:requireTenant},async request=>{
    const org=request.tenant.id, user=request.user.id, role=request.tenant.role;
    const admin=['owner','admin'].includes(role);
    const {rows:[metrics]}=await pool.query(`SELECT
      (SELECT count(*) FROM programmes WHERE organisation_id=$1 AND ($3::boolean OR status='published')) AS programmes,
      (SELECT count(*) FROM applications WHERE organisation_id=$1 AND ($3::boolean OR applicant_id=$2) AND status='enrolled') AS enrolled,
      (SELECT count(*) FROM tasks WHERE organisation_id=$1 AND ($3::boolean OR assignee_id=$2 OR ($4='mentor' AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=tasks.organisation_id AND e.mentor_id=$2 AND e.id=tasks.enrolment_id AND e.beneficiary_id=tasks.assignee_id))) AND status IN ('assigned','returned')) AS open_tasks,
      (SELECT count(*) FROM tasks WHERE organisation_id=$1 AND ($3::boolean OR assignee_id=$2 OR ($4='mentor' AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=tasks.organisation_id AND e.mentor_id=$2 AND e.id=tasks.enrolment_id AND e.beneficiary_id=tasks.assignee_id))) AND status='completed') AS completed_tasks,
      (SELECT count(*) FROM mentor_sessions WHERE organisation_id=$1 AND ($3::boolean OR mentor_id=$2 OR beneficiary_id=$2)) AS sessions,
      (SELECT count(*) FROM monthly_returns WHERE organisation_id=$1 AND ($3::boolean OR user_id=$2)) AS returns,
      (SELECT COALESCE(sum(budget_cents),0) FROM programmes WHERE organisation_id=$1 AND $3::boolean) AS budget_cents,
      (SELECT COALESCE(sum(amount_cents),0) FROM ledger_entries WHERE organisation_id=$1 AND $3::boolean) AS approved_cents`,[org,user,admin,role]);
    return {role,metrics};
  });
  app.get('/organisations/:orgId', {preHandler:requireTenant},async request=>{
    const {rows}=await pool.query('SELECT id,name,slug,status,created_at FROM organisations WHERE id=$1',[request.tenant.id]);
    return {organisation:rows[0],role:request.tenant.role};
  });
  app.get('/organisations/:orgId/users',{preHandler:requireAdmin},async request=>{
    const q=paging(request);
    const {rows}=await pool.query(`SELECT u.id,u.email,u.verified_at,u.disabled_at,m.role,m.active FROM memberships m
      JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 AND u.email ILIKE $2
      ORDER BY u.created_at DESC LIMIT $3 OFFSET $4`,[request.tenant.id,'%'+q.search+'%',q.limit,q.offset]);
    return {data:rows,page:q.page,limit:q.limit};
  });
  app.patch('/organisations/:orgId/users/:userId',{preHandler:allow('owner')},async(request,reply)=>{
    const body=z.object({role:z.enum(['admin','mentor','beneficiary','viewer']).optional(),active:z.boolean().optional()})
      .refine(x=>x.role!==undefined||x.active!==undefined).parse(request.body);
    const id=uuid.parse(request.params.userId);
    const result=await transaction(async client=>{
      const {rows}=await client.query('SELECT role FROM memberships WHERE organisation_id=$1 AND user_id=$2 FOR UPDATE',[request.tenant.id,id]);
      if(!rows[0]||rows[0].role==='owner') return false;
      await client.query('UPDATE memberships SET role=COALESCE($3,role),active=COALESCE($4,active) WHERE organisation_id=$1 AND user_id=$2',[request.tenant.id,id,body.role??null,body.active??null]);
      await audit(client,request,'membership.updated','user',id,body);
      return true;
    });
    if(!result)return reply.code(404).send({error:'Member not found or owner protected'});
    return {ok:true};
  });
  app.post('/organisations/:orgId/invitations',{preHandler:requireAdmin},async(request,reply)=>{
    const input=z.object({email:z.email().max(254),role:z.enum(['admin','mentor','beneficiary','viewer'])}).parse(request.body);
    const raw=token(),email=normaliseEmail(input.email);
    await pool.query('INSERT INTO invitations(organisation_id,email,role,token_hash,expires_at,invited_by) VALUES($1,$2,$3,$4,$5,$6)',
      [request.tenant.id,email,input.role,digest(raw),newTokenExpiry(60*24*7),request.user.id]);
    try {await sendLink(email,'SME-Plaform invitation','/?action=invite',raw);}
    catch(error){request.log.error(error);return reply.code(503).send({error:'Invitation created but delivery failed; retry with a new invitation'});}
    return reply.code(201).send({message:'Invitation sent'});
  });
  app.post('/invitations/accept',{preHandler:async(request,reply)=>{ const {requireUser}=await import('./auth.js');await requireUser(request,reply); }},async(request,reply)=>{
    const data=z.object({token:z.string().min(30)}).parse(request.body);
    const result=await transaction(async client=>{
      const {rows}=await client.query(`UPDATE invitations SET accepted_at=now()
        WHERE token_hash=$1 AND accepted_at IS NULL AND expires_at>now()
        AND email=$2 RETURNING organisation_id,role`,[digest(data.token),request.user.email]);
      if(!rows[0])return null;
      await client.query(`INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)
        ON CONFLICT(organisation_id,user_id) DO NOTHING`,[rows[0].organisation_id,request.user.id,rows[0].role]);
      return rows[0];
    });
    if(!result)return reply.code(400).send({error:'Invalid, expired or mismatched invitation'});
    return {ok:true};
  });
  app.get('/organisations/:orgId/enrolments',{preHandler:requireTenant},async request=>{
    const {rows}=await pool.query(`SELECT e.*,p.name AS programme_name,a.business_name,u.email AS beneficiary_email,m.email AS mentor_email FROM enrolments e JOIN programmes p ON p.id=e.programme_id LEFT JOIN applications a ON a.id=e.application_id JOIN users u ON u.id=e.beneficiary_id LEFT JOIN users m ON m.id=e.mentor_id WHERE e.organisation_id=$1 AND ($2::boolean OR ($4='mentor' AND e.mentor_id=$3) OR ($4='beneficiary' AND e.beneficiary_id=$3)) ORDER BY e.created_at DESC LIMIT 200`,[request.tenant.id,['owner','admin'].includes(request.tenant.role),request.user.id,request.tenant.role]);
    return {data:rows};
  });
  app.patch('/organisations/:orgId/enrolments/:id',{preHandler:requireAdmin},async(request,reply)=>{
    const {mentorId}=z.object({mentorId:uuid.nullable()}).parse(request.body);
    const result=await transaction(async client=>{
      if(mentorId){const {rows}=await client.query("SELECT 1 FROM memberships m JOIN provider_appointments a ON a.organisation_id=m.organisation_id AND a.provider_id=m.user_id JOIN enrolments e ON e.organisation_id=a.organisation_id AND e.programme_id=a.programme_id JOIN programmes p ON p.id=e.programme_id AND p.organisation_id=e.organisation_id WHERE m.organisation_id=$1 AND m.user_id=$2 AND m.active AND m.role='mentor' AND e.id=$3 AND a.status='accepted' AND current_date BETWEEN a.starts_on AND a.ends_on AND p.status<>'archived' FOR SHARE OF a",[request.tenant.id,mentorId,uuid.parse(request.params.id)]);if(!rows.length)return null;}
      const {rows}=await client.query('UPDATE enrolments SET mentor_id=$3 WHERE organisation_id=$1 AND id=$2 RETURNING *',[request.tenant.id,uuid.parse(request.params.id),mentorId]);
      if(rows[0])await audit(client,request,'enrolment.mentor_assigned','enrolment',rows[0].id,{mentorId});return rows[0];
    });
    if(!result)return reply.code(404).send({error:'Enrolment or active mentor not found'});return result;
  });
  app.get('/organisations/:orgId/milestones',{preHandler:requireTenant},async request=>{
    const {rows}=await pool.query(`SELECT m.*,p.name AS programme_name,a.business_name FROM development_milestones m JOIN enrolments e ON e.id=m.enrolment_id AND e.organisation_id=m.organisation_id JOIN programmes p ON p.id=e.programme_id LEFT JOIN applications a ON a.id=e.application_id WHERE m.organisation_id=$1 AND ($2::boolean OR ($4='mentor' AND e.mentor_id=$3) OR ($4='beneficiary' AND e.beneficiary_id=$3)) ORDER BY m.created_at DESC LIMIT 200`,[request.tenant.id,['owner','admin'].includes(request.tenant.role),request.user.id,request.tenant.role]);return {data:rows};
  });
  app.post('/organisations/:orgId/milestones',{preHandler:requireStaff},async(request,reply)=>{
    const d=z.object({enrolmentId:uuid,title:nonempty,description:z.string().max(10000).default(''),dueOn:z.iso.date().optional()}).parse(request.body);
    const row=await transaction(async client=>{const {rows}=await client.query(`INSERT INTO development_milestones(organisation_id,enrolment_id,title,description,due_on) SELECT $1,e.id,$3,$4,$5 FROM enrolments e WHERE e.organisation_id=$1 AND e.id=$2 AND ($6::boolean OR e.mentor_id=$7) RETURNING *`,[request.tenant.id,d.enrolmentId,d.title,d.description,d.dueOn??null,['owner','admin'].includes(request.tenant.role),request.user.id]);if(rows[0])await audit(client,request,'milestone.created','milestone',rows[0].id);return rows[0];});if(!row)return reply.code(404).send({error:'Assigned enrolment not found'});return reply.code(201).send(row);
  });
  app.patch('/organisations/:orgId/milestones/:id',{preHandler:requireStaff},async(request,reply)=>{
    const d=z.object({status:z.enum(['open','completed'])}).parse(request.body);
    const row=await transaction(async client=>{const {rows}=await client.query(`UPDATE development_milestones m SET status=$3 FROM enrolments e WHERE m.organisation_id=$1 AND m.id=$2 AND e.id=m.enrolment_id AND e.organisation_id=m.organisation_id AND ($4::boolean OR e.mentor_id=$5) RETURNING m.*`,[request.tenant.id,uuid.parse(request.params.id),d.status,['owner','admin'].includes(request.tenant.role),request.user.id]);if(rows[0])await audit(client,request,'milestone.updated','milestone',rows[0].id,d);return rows[0];});if(!row)return reply.code(404).send({error:'Milestone not found'});return row;
  });
  app.get('/organisations/:orgId/participants',{preHandler:requireStaff},async request=>{
    const {rows}=await pool.query(`SELECT u.id,u.email,m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.organisation_id=$1 AND m.active AND u.disabled_at IS NULL AND m.role IN ('mentor','beneficiary') AND ($2::boolean OR u.id=$3 OR EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=m.organisation_id AND e.mentor_id=$3 AND e.beneficiary_id=u.id)) ORDER BY u.email`,[request.tenant.id,['owner','admin'].includes(request.tenant.role),request.user.id]);
    return {data:rows};
  });
  app.get('/organisations/:orgId/programmes',{preHandler:requireTenant},async request=>{
    const q=paging(request);
    const {rows}=await pool.query(`SELECT * FROM programmes WHERE organisation_id=$1 AND name ILIKE $2 AND ($5::boolean OR ($6='mentor' AND EXISTS(SELECT 1 FROM provider_appointments a WHERE a.organisation_id=programmes.organisation_id AND a.programme_id=programmes.id AND a.provider_id=$7 AND a.status='accepted' AND current_date BETWEEN a.starts_on AND a.ends_on) AND status<>'archived') OR ($6<>'mentor' AND status='published')) ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
      [request.tenant.id,'%'+q.search+'%',q.limit,q.offset,['owner','admin'].includes(request.tenant.role),request.tenant.role,request.user.id]);
    return {data:rows.map(row=>['owner','admin'].includes(request.tenant.role)?row:(({budget_cents:_budget,...rest})=>rest)(row)),page:q.page,limit:q.limit};
  });
  app.post('/organisations/:orgId/programmes',{preHandler:requireAdmin},async(request,reply)=>{
    const data=z.object({name:nonempty,description:z.string().max(10000).default(''),budgetCents:z.number().int().min(0).max(1000000000000).default(0)}).parse(request.body);
    const result=await transaction(async client=>{
      const {rows}=await client.query(`INSERT INTO programmes(organisation_id,name,description,budget_cents)
        VALUES($1,$2,$3,$4) RETURNING *`,[request.tenant.id,data.name,data.description,data.budgetCents]);
      await audit(client,request,'programme.created','programme',rows[0].id);
      return rows[0];
    });
    return reply.code(201).send(result);
  });
  app.patch('/organisations/:orgId/programmes/:id',{preHandler:requireAdmin},async(request,reply)=>{
    const id=uuid.parse(request.params.id);
    const data=z.object({name:nonempty.optional(),description:z.string().max(10000).optional(),
      status:z.enum(['draft','published','archived']).optional(),budgetCents:z.number().int().min(0).max(1000000000000).optional(),budgetReason:z.string().max(1000).optional()}).parse(request.body);
    const result=await transaction(async client=>{
      const {rows:[old]}=await client.query('SELECT * FROM programmes WHERE id=$1 AND organisation_id=$2 FOR UPDATE',[id,request.tenant.id]);
      if(!old)return {code:404,error:'Programme not found'};
      const transitions={draft:['published','archived'],published:['archived'],archived:[]};
      if(data.status&&data.status!==old.status&&!transitions[old.status].includes(data.status))return {code:409,error:'Invalid programme transition'};
      if(data.budgetCents!==undefined){
        if(!data.budgetReason?.trim())return {code:400,error:'Budget amendment reason required'};
        const {rows:[total]}=await client.query('SELECT COALESCE(sum(l.amount_cents),0) AS amount FROM ledger_entries l JOIN milestone_signoffs s ON s.id=l.signoff_id WHERE l.organisation_id=$1 AND s.programme_id=$2',[request.tenant.id,id]);
        if(BigInt(total.amount)>BigInt(data.budgetCents))return {code:409,error:'Budget cannot fall below approved allocations'};
      }
      const {rows:[updated]}=await client.query('UPDATE programmes SET name=COALESCE($3,name),description=COALESCE($4,description),status=COALESCE($5,status),budget_cents=COALESCE($6,budget_cents) WHERE id=$1 AND organisation_id=$2 RETURNING *',[id,request.tenant.id,data.name??null,data.description??null,data.status??null,data.budgetCents??null]);
      await audit(client,request,'programme.updated','programme',id,{before:{status:old.status,budgetCents:old.budget_cents},after:{status:updated.status,budgetCents:updated.budget_cents},reason:data.budgetReason??null});
      return updated;
    });
    if(result.error)return reply.code(result.code).send({error:result.error});return result;
  });
  app.get('/organisations/:orgId/applications',{preHandler:requireAdmin},async request=>{
    const q=paging(request);
    const {rows}=await pool.query(`SELECT * FROM applications WHERE organisation_id=$1 AND business_name ILIKE $2 ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
      [request.tenant.id,'%'+q.search+'%',q.limit,q.offset]);
    return {data:rows,page:q.page,limit:q.limit};
  });
  app.post('/organisations/:orgId/applications',{preHandler:allow('beneficiary')},async(request,reply)=>{
    const data=z.object({programmeId:uuid,businessName:nonempty}).parse(request.body);
    const {rows}=await pool.query(`INSERT INTO applications(organisation_id,programme_id,applicant_id,business_name)
      SELECT $1,p.id,$3,$4 FROM programmes p WHERE p.id=$2 AND p.organisation_id=$1 AND p.status='published'
      RETURNING *`,[request.tenant.id,data.programmeId,request.user.id,data.businessName]);
    if(!rows[0])return reply.code(404).send({error:'Published programme not found'});
    return reply.code(201).send(rows[0]);
  });
  app.get('/organisations/:orgId/my-applications',{preHandler:requireTenant},async request=>{
    const {rows}=await pool.query('SELECT * FROM applications WHERE organisation_id=$1 AND applicant_id=$2 ORDER BY created_at DESC',
      [request.tenant.id,request.user.id]);
    return {data:rows};
  });
  app.patch('/organisations/:orgId/applications/:id',{preHandler:requireAdmin},async(request,reply)=>{
    const data=z.object({status:z.enum(['review','approved','rejected','enrolled'])}).parse(request.body);
    const result=await transaction(async client=>{
      const {rows:existing}=await client.query('SELECT status FROM applications WHERE id=$1 AND organisation_id=$2 FOR UPDATE',
        [uuid.parse(request.params.id),request.tenant.id]);
      if(!existing[0])return {code:404,error:'Application not found'};
      const transitions={submitted:['review','approved','rejected'],review:['approved','rejected'],approved:['enrolled'],rejected:[],enrolled:[]};
      if(!transitions[existing[0].status]?.includes(data.status))return {code:409,error:'Invalid application status transition'};
      const {rows}=await client.query('UPDATE applications SET status=$3 WHERE id=$1 AND organisation_id=$2 RETURNING *',
        [uuid.parse(request.params.id),request.tenant.id,data.status]);
      if(data.status==='enrolled') await client.query('INSERT INTO enrolments(organisation_id,programme_id,beneficiary_id,application_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[request.tenant.id,rows[0].programme_id,rows[0].applicant_id,rows[0].id]);
      await audit(client,request,'application.status_changed','application',rows[0].id,{before:existing[0].status,after:data.status});
      return rows[0];
    });
    if(result.error)return reply.code(result.code).send({error:result.error});
    return result;
  });
  app.get('/organisations/:orgId/tasks',{preHandler:requireTenant},async request=>{
    const q=paging(request);
    const staff=['owner','admin'].includes(request.tenant.role);
    const {rows}=await pool.query(`SELECT * FROM tasks WHERE organisation_id=$1 AND ($2::boolean OR assignee_id=$3 OR ($7='mentor' AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=tasks.organisation_id AND e.mentor_id=$3 AND e.id=tasks.enrolment_id AND e.beneficiary_id=tasks.assignee_id)))
      AND title ILIKE $4 ORDER BY created_at DESC LIMIT $5 OFFSET $6`,
      [request.tenant.id,staff,request.user.id,'%'+q.search+'%',q.limit,q.offset,request.tenant.role]);
    return {data:rows,page:q.page,limit:q.limit};
  });
  app.post('/organisations/:orgId/tasks',{preHandler:requireStaff},async(request,reply)=>{
    const data=z.object({assigneeId:uuid,enrolmentId:uuid.optional(),title:nonempty,description:z.string().max(10000).default(''),dueAt:z.iso.datetime().optional()}).parse(request.body);
    const result=await transaction(async client=>{
      const scope=await client.query('SELECT id FROM enrolments WHERE organisation_id=$1 AND beneficiary_id=$2 AND ($3::uuid IS NULL OR id=$3) AND ($4::boolean OR mentor_id=$5) FOR SHARE',[request.tenant.id,data.assigneeId,data.enrolmentId??null,['owner','admin'].includes(request.tenant.role),request.user.id]);
      if(scope.rowCount!==1)return {error:'Select a single authorised programme enrolment',code:403};
      const {rows}=await client.query(`INSERT INTO tasks(organisation_id,assignee_id,title,description,due_at,enrolment_id)
      SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS(SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2 AND active AND role='beneficiary') RETURNING *`,[request.tenant.id,data.assigneeId,data.title,data.description,data.dueAt??null,scope.rows[0].id]);
      if(!rows[0])return {error:'Assignee is not an active member',code:400};
      await audit(client,request,'task.created','task',rows[0].id);return rows[0];
    });
    if(result.error)return reply.code(result.code).send({error:result.error});return reply.code(201).send(result);
  });
  app.patch('/organisations/:orgId/tasks/:id',{preHandler:requireTenant},async(request,reply)=>{
    const data=z.object({status:z.enum(['assigned','submitted','returned','completed']),note:z.string().trim().max(10000).optional()}).parse(request.body);
    const staff=['owner','admin','mentor'].includes(request.tenant.role);
    const allowed=staff?['assigned','returned','completed']:request.tenant.role==='beneficiary'?['submitted']:[];
    if(!allowed.includes(data.status))return reply.code(403).send({error:'Status transition forbidden'});
    if(['submitted','returned'].includes(data.status)&&!data.note?.trim())return reply.code(400).send({error:'Evidence or return reason is required'});
    const result=await transaction(async client=>{const {rows}=await client.query(`UPDATE tasks SET status=$3,evidence_note=CASE WHEN $3='submitted' THEN COALESCE($7,evidence_note) ELSE evidence_note END,review_note=CASE WHEN $3 IN ('returned','completed') THEN COALESCE($7,review_note) ELSE review_note END WHERE id=$1 AND organisation_id=$2
      AND ($4::boolean OR assignee_id=$5 OR ($6='mentor' AND EXISTS(SELECT 1 FROM enrolments e WHERE e.organisation_id=tasks.organisation_id AND e.mentor_id=$5 AND e.id=tasks.enrolment_id AND e.beneficiary_id=tasks.assignee_id))) AND (($3='submitted' AND status IN ('assigned','returned')) OR ($3 IN ('returned','completed') AND status='submitted') OR ($3='assigned' AND status='returned')) RETURNING *`,[uuid.parse(request.params.id),request.tenant.id,data.status,['owner','admin'].includes(request.tenant.role),request.user.id,request.tenant.role,data.note??null]);
      if(rows[0])await audit(client,request,'task.'+data.status,'task',rows[0].id);return rows[0];});
    if(!result)return reply.code(404).send({error:'Task not found or invalid transition'});
    return result;
  });
  app.get('/organisations/:orgId/sessions',{preHandler:requireTenant},async request=>{
    const staff=['owner','admin'].includes(request.tenant.role);
    const {rows}=await pool.query(`SELECT * FROM mentor_sessions WHERE organisation_id=$1
      AND ($2::boolean OR beneficiary_id=$3 OR (mentor_id=$3 AND EXISTS(SELECT 1 FROM enrolments e WHERE e.id=mentor_sessions.enrolment_id AND e.mentor_id=$3))) ORDER BY starts_at DESC LIMIT 100`,
      [request.tenant.id,staff,request.user.id]);
    return {data:rows};
  });
  app.post('/organisations/:orgId/sessions',{preHandler:requireStaff},async(request,reply)=>{
    const data=z.object({mentorId:uuid,beneficiaryId:uuid,enrolmentId:uuid.optional(),startsAt:z.iso.datetime(),notes:z.string().max(10000).default('')}).parse(request.body);
    const result=await transaction(async client=>{
      const scope=await client.query('SELECT e.id FROM enrolments e JOIN provider_appointments a ON a.organisation_id=e.organisation_id AND a.programme_id=e.programme_id AND a.provider_id=e.mentor_id WHERE e.organisation_id=$1 AND e.beneficiary_id=$2 AND e.mentor_id=$3 AND ($4::uuid IS NULL OR e.id=$4) AND a.status=\'accepted\' AND current_date BETWEEN a.starts_on AND a.ends_on AND $5::timestamptz::date BETWEEN a.starts_on AND a.ends_on FOR SHARE OF e,a',[request.tenant.id,data.beneficiaryId,data.mentorId,data.enrolmentId??null,data.startsAt]);
      if(scope.rowCount!==1||(request.tenant.role==='mentor'&&data.mentorId!==request.user.id))return {error:'Select a single authorised programme enrolment with an active appointment',code:403};
      const {rows}=await client.query(`INSERT INTO mentor_sessions(organisation_id,mentor_id,beneficiary_id,starts_at,notes,enrolment_id)
      SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS(SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$2 AND active AND role='mentor') AND EXISTS(SELECT 1 FROM memberships WHERE organisation_id=$1 AND user_id=$3 AND active AND role='beneficiary') RETURNING *`,[request.tenant.id,data.mentorId,data.beneficiaryId,data.startsAt,data.notes,scope.rows[0].id]);
      if(!rows[0])return {error:'Session participants must belong to the organisation',code:400};
      await audit(client,request,'session.created','session',rows[0].id);return rows[0];
    });
    if(result.error)return reply.code(result.code).send({error:result.error});return reply.code(201).send(result);
  });
  app.patch('/organisations/:orgId/sessions/:id',{preHandler:requireStaff},async(request,reply)=>{
    const d=z.object({status:z.enum(['completed','cancelled']),notes:z.string().max(10000).optional()}).parse(request.body);
    const row=await transaction(async client=>{const {rows}=await client.query(`UPDATE mentor_sessions SET status=$3,notes=COALESCE($4,notes) WHERE organisation_id=$1 AND id=$2 AND status='planned' AND ($5::boolean OR (mentor_id=$6 AND EXISTS(SELECT 1 FROM enrolments e WHERE e.id=mentor_sessions.enrolment_id AND e.mentor_id=$6))) RETURNING *`,[request.tenant.id,uuid.parse(request.params.id),d.status,d.notes??null,['owner','admin'].includes(request.tenant.role),request.user.id]);if(rows[0])await audit(client,request,'session.'+d.status,'session',rows[0].id);return rows[0];});if(!row)return reply.code(404).send({error:'Planned session not found'});return row;
  });
  app.get('/organisations/:orgId/returns',{preHandler:requireTenant},async request=>{
    const staff=['owner','admin'].includes(request.tenant.role);
    const {rows}=await pool.query(`SELECT * FROM monthly_returns WHERE organisation_id=$1 AND ($2::boolean OR user_id=$3) ORDER BY period DESC LIMIT 100`,
      [request.tenant.id,staff,request.user.id]);
    return {data:rows};
  });
  app.post('/organisations/:orgId/returns',{preHandler:allow('beneficiary')},async(request,reply)=>{
    const data=z.object({period:z.iso.date(),revenueCents:z.number().int().min(0),expensesCents:z.number().int().min(0),jobs:z.number().int().min(0).default(0)}).parse(request.body);
    const {rows}=await pool.query(`INSERT INTO monthly_returns(organisation_id,user_id,period,revenue_cents,expenses_cents,jobs)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[request.tenant.id,request.user.id,data.period,data.revenueCents,data.expensesCents,data.jobs]);
    return reply.code(201).send(rows[0]);
  });
  app.get('/organisations/:orgId/signoffs',{preHandler:requireStaff},async request=>{
    const staff=['owner','admin'].includes(request.tenant.role);
    const q=paging(request);
    const {rows}=await pool.query(`SELECT id,programme_id,amount_cents,status,requested_by,decided_by,decided_at,created_at,evidence_id,conflict_declaration,approver_conflict_declaration,duplicate_review_note
       FROM milestone_signoffs WHERE organisation_id=$1 AND ($2::boolean OR (requested_by=$3 AND EXISTS(SELECT 1 FROM provider_appointments a WHERE a.organisation_id=milestone_signoffs.organisation_id AND a.programme_id=milestone_signoffs.programme_id AND a.provider_id=$3 AND a.status='accepted' AND current_date BETWEEN a.starts_on AND a.ends_on)))
       ORDER BY created_at DESC LIMIT $4 OFFSET $5`,
       [request.tenant.id,staff,request.user.id,q.limit,q.offset]);
    return {data:rows,page:q.page,limit:q.limit};
  });
  app.post('/organisations/:orgId/signoffs',{preHandler:requireStaff},async(request,reply)=>{
    const data=z.object({programmeId:uuid,evidenceId:uuid,amountCents:z.number().int().min(1).max(1000000000000),conflictDeclaration:z.literal('no_known_conflict')}).parse(request.body);
    const row=await transaction(async client=>{
      const {rows:[v]}=await client.query(`SELECT v.id FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id JOIN enrolments e ON e.id=m.enrolment_id JOIN programmes p ON p.id=e.programme_id WHERE v.organisation_id=$1 AND v.id=$2 AND p.id=$3 AND p.status='published' AND m.status='completed' AND v.status='approved' AND ($4::boolean OR e.mentor_id=$5) FOR SHARE OF v,m,e,p`,[request.tenant.id,data.evidenceId,data.programmeId,['owner','admin'].includes(request.tenant.role),request.user.id]);
      if(!v)return null;
      const {rows:[result]}=await client.query('INSERT INTO milestone_signoffs(organisation_id,programme_id,amount_cents,requested_by,evidence_id,conflict_declaration) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[request.tenant.id,data.programmeId,data.amountCents,request.user.id,data.evidenceId,data.conflictDeclaration]);await audit(client,request,'signoff.requested','signoff',result.id,{evidenceId:data.evidenceId});return result;
    });
    if(!row)return reply.code(409).send({error:'Approved evidence for an assigned active programme required'});
    return reply.code(201).send(row);
  });
  app.post('/organisations/:orgId/signoffs/:id/decision',{preHandler:requireAdmin},async(request,reply)=>{
    const data=z.object({decision:z.enum(['approved','rejected']),conflictDeclaration:z.literal('no_known_conflict').optional(),duplicateReviewNote:z.string().trim().min(3).max(2000).optional()}).parse(request.body);
    const id=uuid.parse(request.params.id);
    const result=await transaction(async client=>{
      const {rows}=await client.query('SELECT * FROM milestone_signoffs WHERE id=$1 AND organisation_id=$2 FOR UPDATE',[id,request.tenant.id]);
      const signoff=rows[0];
      if(!signoff)return {error:'Not found',code:404};
      if(signoff.status!=='requested')return {error:'Already processed',code:409};
      if(signoff.requested_by===request.user.id)return {error:'Requester cannot approve their own signoff',code:403};
      if(data.decision==='approved') {
        if(!data.conflictDeclaration)return {error:'Approver conflict declaration required',code:400};
        if(!signoff.evidence_id)return {error:'Legacy request has no verified evidence; reject and resubmit',code:409};
        const {rows:[evidence]}=await client.query("SELECT v.id FROM milestone_evidence v JOIN development_milestones m ON m.id=v.milestone_id WHERE v.id=$1 AND v.organisation_id=$2 AND v.status='approved' AND m.status='completed' FOR SHARE OF v,m",[signoff.evidence_id,request.tenant.id]);if(!evidence)return {error:'Evidence is no longer eligible',code:409};
        const {rows:budget}=await client.query('SELECT budget_cents,status FROM programmes WHERE id=$1 AND organisation_id=$2 FOR UPDATE',[signoff.programme_id,request.tenant.id]);
        if(budget[0]?.status!=='published')return {error:'Programme is not active',code:409};
        const {rows:[doc]}=await client.query('SELECT d.id,d.content_sha256 FROM milestone_evidence v JOIN private_documents d ON d.id=v.document_id WHERE v.id=$1 AND v.organisation_id=$2',[signoff.evidence_id,request.tenant.id]);
        if(!doc?.content_sha256)return {error:'Evidence document fingerprint unavailable; submit a newly uploaded document',code:409};
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[request.tenant.id+':'+doc.content_sha256]);
        const {rows:[duplicate]}=await client.query(`SELECT EXISTS(SELECT 1 FROM milestone_signoffs s JOIN milestone_evidence v ON v.id=s.evidence_id JOIN private_documents d ON d.id=v.document_id WHERE s.organisation_id=$1 AND s.id<>$2 AND s.status='approved' AND d.content_sha256=$3) AS found`,[request.tenant.id,id,doc.content_sha256]);
        if(duplicate.found&&!data.duplicateReviewNote)return {error:'Matching document previously funded. Independent duplicate review explanation required',code:409};
        const {rows:total}=await client.query('SELECT COALESCE(SUM(amount_cents),0)::bigint AS amount FROM ledger_entries WHERE organisation_id=$1 AND signoff_id IN (SELECT id FROM milestone_signoffs WHERE programme_id=$2)',[request.tenant.id,signoff.programme_id]);
        if(BigInt(total[0].amount)+BigInt(signoff.amount_cents)>BigInt(budget[0].budget_cents))return {error:'Programme budget exceeded',code:409};
        await client.query('INSERT INTO ledger_entries(organisation_id,signoff_id,amount_cents) VALUES($1,$2,$3)',[request.tenant.id,id,signoff.amount_cents]);
      }
      await client.query('UPDATE milestone_signoffs SET status=$3,decided_by=$4,decided_at=now(),approver_conflict_declaration=$5,duplicate_review_note=$6 WHERE id=$1 AND organisation_id=$2',
        [id,request.tenant.id,data.decision,request.user.id,data.conflictDeclaration??null,data.duplicateReviewNote??null]);
      await audit(client,request,'signoff.'+data.decision,'signoff',id,{amountCents:signoff.amount_cents});
      return {ok:true,decision:data.decision};
    });
    if(result.error)return reply.code(result.code).send({error:result.error});
    return result;
  });
  app.get('/organisations/:orgId/audit',{preHandler:requireAdmin},async request=>{
    const q=paging(request);
    const {rows}=await pool.query('SELECT * FROM audit_events WHERE organisation_id=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3',
      [request.tenant.id,q.limit,q.offset]);
    return {data:rows,page:q.page,limit:q.limit};
  });
}
