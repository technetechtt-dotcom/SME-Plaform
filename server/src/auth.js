import { z } from 'zod';
import { pool, transaction, bindTenant } from './db.js';
import { token, digest, normaliseEmail, hashPassword, verifyPassword, sessionDays, cookieName, cookieOptions, newTokenExpiry } from './security.js';
import { configured,enabled as mfaEnabled,generateSecret,seal,open,encodeBase32,matchStep } from './mfa.js';
import { sendLink } from './email.js';
const email = z.email().max(254);
const password = z.string().min(12).max(128);
const credentials = z.object({ email, password });
const orgInput = credentials.extend({ organisationName: z.string().trim().min(2).max(200), slug: z.string().regex(/^[a-z0-9-]{3,80}$/), institutionType:z.enum(['government','municipality','venture_capital','funder','corporate','enterprise_development','incubator','university','ngo','other']).default('enterprise_development') });
async function issueSession(reply, userId) {
  const raw = token();
  await pool.query('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,$3)', [userId, digest(raw), new Date(Date.now() + sessionDays * 86400000)]);
  reply.setCookie(cookieName, raw, cookieOptions());
}
async function audit(orgId, actorId, action, metadata = {}) {
  await pool.query('INSERT INTO audit_events(organisation_id,actor_id,action,metadata) VALUES ($1,$2,$3,$4)', [orgId,actorId,action,metadata]);
}
export async function requireUser(request, reply) {
  const raw = request.cookies[cookieName];
  if (!raw) return reply.code(401).send({ error: 'Unauthenticated' });
  const { rows } = await pool.query(`SELECT u.id,u.email,u.verified_at,u.disabled_at,s.id AS session_id,
    (u.mfa_secret IS NOT NULL) AS mfa_enrolled
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`, [digest(raw)]);
  const user = rows[0];
  if (!user || user.disabled_at || !user.verified_at) return reply.code(401).send({ error: 'Unauthenticated' });
  request.user = user;
}
async function resolveTenant(request, reply) {
  await requireUser(request, reply);
  if (reply.sent) return;
  const { rows } = await pool.query(`SELECT m.role,o.status FROM memberships m JOIN organisations o ON o.id=m.organisation_id
   WHERE m.organisation_id=$1 AND m.user_id=$2 AND m.active=true`, [request.params.orgId,request.user.id]);
  if (!rows[0] || rows[0].status!=='active') return reply.code(403).send({ error: 'Access denied' });
  request.tenant = { id: request.params.orgId, role: rows[0].role };
  bindTenant(request.tenant.id,request.user.id,request.tenant.role);
  // Mandatory MFA (only while MFA_ENABLED=true; MFA is currently off):
  // owners and admins must be enrolled before any tenant access. Enrolment
  // itself happens through /auth/mfa/* (session-only), and enrolled users
  // prove possession at login, so an unenrolled privileged session is the
  // only state that can reach this point.
  if (mfaEnabled() && ['owner','admin'].includes(request.tenant.role) && !request.user.mfa_enrolled) {
    return reply.code(403).send({
      error: 'Multi-factor authentication enrolment is required for privileged accounts',
      code: 'MFA_SETUP_REQUIRED'
    });
  }
}
export async function requireWorkspaceMember(request, reply) {
  await resolveTenant(request, reply);
}
export async function requireTenant(request,reply){
  await resolveTenant(request,reply);
  if(!reply.sent&&['investor','government'].includes(request.tenant.role))return reply.code(403).send({error:'Stakeholder access is limited to authorised workspaces'});
}
export function allow(...roles) {
  return async (request, reply) => {
    await resolveTenant(request,reply);
    if (!reply.sent && !roles.includes(request.tenant.role)) return reply.code(403).send({ error:'Insufficient permissions' });
  };
}
export async function authRoutes(app) {
  app.post('/auth/register-organisation', async (request,reply) => {
    const data = orgInput.parse(request.body);
    const raw = token(), mail = normaliseEmail(data.email);
    const result = await transaction(async client => {
      const hash = await hashPassword(data.password);
      const org = await client.query('INSERT INTO organisations(name,slug,institution_type) VALUES($1,$2,$3) RETURNING id',[data.organisationName,data.slug,data.institutionType]);
      const user = await client.query('INSERT INTO users(email,password_hash) VALUES($1,$2) RETURNING id',[mail,hash]);
      await client.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',[org.rows[0].id,user.rows[0].id,'owner']);
      await client.query('INSERT INTO auth_tokens(user_id,purpose,token_hash,expires_at) VALUES($1,$2,$3,$4)',[user.rows[0].id,'verify',digest(raw),newTokenExpiry(60*24)]);
      return { organisationId:org.rows[0].id, userId:user.rows[0].id };
    });
    try { await sendLink(mail,'Verify your SME-Plaform account','/?action=verify',raw); }
    catch(error) { request.log.error(error); return reply.code(503).send({ error:'Email delivery unavailable; contact support to complete verification' }); }
    await audit(result.organisationId,result.userId,'organisation.registered');
    return reply.code(201).send({ message:'Verification email sent. Organisation pending approval.' });
  });
  app.post('/auth/register-invited',async(request,reply)=>{
    const data=credentials.extend({invitationToken:z.string().min(30)}).parse(request.body);
    const mail=normaliseEmail(data.email);
    const hash=await hashPassword(data.password);
    const accepted=await transaction(async client=>{
      const {rows}=await client.query(`UPDATE invitations SET accepted_at=now()
        WHERE token_hash=$1 AND email=$2 AND accepted_at IS NULL AND expires_at>now()
        RETURNING organisation_id,role`,[digest(data.invitationToken),mail]);
      if(!rows[0])return false;
      const user=await client.query('INSERT INTO users(email,password_hash,verified_at) VALUES($1,$2,now()) RETURNING id',[mail,hash]);
      await client.query('INSERT INTO memberships(organisation_id,user_id,role) VALUES($1,$2,$3)',
        [rows[0].organisation_id,user.rows[0].id,rows[0].role]);
      return true;
    });
    if(!accepted)return reply.code(400).send({error:'Invalid or expired invitation'});
    return reply.code(201).send({message:'Invited account created. You can sign in.'});
  });
  app.post('/auth/login', async (request,reply) => {
    const data = credentials.extend({otp:z.string().max(80).optional()}).parse(request.body), mail = normaliseEmail(data.email);
    const {rows}=await pool.query('SELECT * FROM users WHERE email=$1',[mail]);
    const user=rows[0];
    // Equalise work for unknown accounts to reduce account enumeration.
    const dummy = '$argon2id$v=19$m=65536,t=3,p=1$u5JlqR78xEavf5g4/hV7cA$47oQ9QJ4wNxgF5/Tqohe7hrRnOgwqk6/Y2JQc8ua6CI';
    let valid = false;
    try { valid = await verifyPassword(user?.password_hash || dummy,data.password); } catch { valid=false; }
    if(!user || !valid || user.disabled_at || (user.locked_until && new Date(user.locked_until)>new Date())) {
      if(user) await pool.query(`UPDATE users SET failed_attempts=failed_attempts+1, locked_until=CASE WHEN failed_attempts>=4 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1`,[user.id]);
      return reply.code(401).send({error:'Invalid credentials or account unavailable'});
    }
    if(!user.verified_at) return reply.code(403).send({error:'Email verification required'});
    if(mfaEnabled() && user.mfa_secret){
      if(!configured())return reply.code(503).send({error:'Account security configuration unavailable'});
      if(!data.otp)return reply.code(401).send({error:'Authenticator or recovery code required',mfaRequired:true});
      const ok=await transaction(async client=>{const {rows:[u]}=await client.query('SELECT mfa_secret,mfa_last_step FROM users WHERE id=$1 FOR UPDATE',[user.id]);if(!u?.mfa_secret)return false;const step=matchStep(open(u.mfa_secret),data.otp,u.mfa_last_step);if(step!==null){await client.query('UPDATE users SET mfa_last_step=$2 WHERE id=$1',[user.id,step]);return true;}const recovery=await client.query('DELETE FROM mfa_recovery_codes WHERE user_id=$1 AND code_hash=$2 RETURNING code_hash',[user.id,digest(data.otp)]);return recovery.rowCount===1;});
      if(!ok){await pool.query("UPDATE users SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts>=4 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1",[user.id]);return reply.code(401).send({error:'Invalid authenticator or recovery code',mfaRequired:true});}
    }
    await pool.query('UPDATE users SET failed_attempts=0,locked_until=NULL WHERE id=$1',[user.id]);
    await issueSession(reply,user.id);
    await audit(null,user.id,'auth.login');
    return { user:{id:user.id,email:user.email} };
  });
  app.get('/auth/mfa/status',{preHandler:requireUser},async request=>{const {rows:[u]}=await pool.query('SELECT mfa_secret IS NOT NULL AS enabled FROM users WHERE id=$1',[request.user.id]);return {enabled:u.enabled,available:mfaEnabled()&&configured(),active:mfaEnabled()};});
  app.post('/auth/mfa/setup',{preHandler:requireUser},async(request,reply)=>{
    if(!mfaEnabled())return reply.code(404).send({error:'Multi-factor authentication is disabled'});
    if(!configured())return reply.code(503).send({error:'MFA is not configured'});
    const d=z.object({password}).parse(request.body);
    const {rows:[u]}=await pool.query('SELECT password_hash,mfa_secret FROM users WHERE id=$1',[request.user.id]);
    if(!await verifyPassword(u.password_hash,d.password))return reply.code(403).send({error:'Invalid password'});
    if(u.mfa_secret)return reply.code(409).send({error:'MFA already enabled'});
    const secret=generateSecret();
    await pool.query("UPDATE users SET mfa_pending=$2,mfa_pending_until=now()+interval '10 minutes' WHERE id=$1 AND mfa_secret IS NULL",[request.user.id,seal(secret)]);
    return {secret:encodeBase32(secret),issuer:'EDP Connect',account:request.user.email};
  });
  app.post('/auth/mfa/enable',{preHandler:requireUser},async(request,reply)=>{
    if(!mfaEnabled())return reply.code(404).send({error:'Multi-factor authentication is disabled'});
    if(!configured())return reply.code(503).send({error:'MFA is not configured'});
    const d=z.object({code:z.string().regex(/^\d{6}$/),password}).parse(request.body);
    const result=await transaction(async client=>{const {rows:[u]}=await client.query('SELECT password_hash,mfa_secret,mfa_pending,mfa_pending_until FROM users WHERE id=$1 FOR UPDATE',[request.user.id]);if(!u||u.mfa_secret||!u.mfa_pending||new Date(u.mfa_pending_until)<=new Date()||!await verifyPassword(u.password_hash,d.password))return null;const step=matchStep(open(u.mfa_pending),d.code);if(step===null)return null;const codes=Array.from({length:8},()=>token());await client.query('UPDATE users SET mfa_secret=mfa_pending,mfa_pending=NULL,mfa_pending_until=NULL,mfa_last_step=$2 WHERE id=$1',[request.user.id,step]);await client.query('DELETE FROM mfa_recovery_codes WHERE user_id=$1',[request.user.id]);for(const code of codes)await client.query('INSERT INTO mfa_recovery_codes(user_id,code_hash) VALUES($1,$2)',[request.user.id,digest(code)]);await client.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND id<>$2',[request.user.id,request.user.session_id]);await client.query("INSERT INTO audit_events(actor_id,action) VALUES($1,'auth.mfa_enabled')",[request.user.id]);return codes;});
    if(!result)return reply.code(400).send({error:'Invalid password, code or expired setup'});return {recoveryCodes:result};
  });
  app.get('/auth/me',{preHandler:requireUser},async request=>{
    const {rows}=await pool.query(`SELECT o.id,o.name,o.status,m.role FROM memberships m JOIN organisations o ON o.id=m.organisation_id WHERE m.user_id=$1 AND m.active=true ORDER BY o.name`,[request.user.id]);
    const {rows:adminRows}=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1',[request.user.id]);
    const required=mfaEnabled()&&(adminRows.length>0||rows.some(m=>['owner','admin'].includes(m.role)));
    return {
      user:{id:request.user.id,email:request.user.email},
      memberships:rows,
      mfa:{ required, enrolled:Boolean(request.user.mfa_enrolled), verified:true, setupRequired:required&&!request.user.mfa_enrolled }
    };
  });
  app.post('/auth/logout',{preHandler:requireUser},async(request,reply)=>{
    await pool.query('UPDATE sessions SET revoked_at=now() WHERE id=$1',[request.user.session_id]);
    reply.clearCookie(cookieName,{path:'/'});
    return {ok:true};
  });
  app.post('/auth/refresh',{preHandler:requireUser},async(request,reply)=>{
    const raw=token();
    const rotated=await transaction(async client=>{const result=await client.query('UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL AND expires_at>now() RETURNING id',[request.user.session_id]);if(!result.rowCount)return false;await client.query('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,$3)',[request.user.id,digest(raw),new Date(Date.now()+sessionDays*86400000)]);return true;});
    if(!rotated)return reply.code(401).send({error:'Session expired'});
    reply.setCookie(cookieName,raw,cookieOptions());
    return {ok:true};
  });
  app.post('/auth/resend-verification',async(request)=>{
    const data=z.object({email}).parse(request.body);
    const address=normaliseEmail(data.email);
    const {rows}=await pool.query('SELECT id FROM users WHERE email=$1 AND verified_at IS NULL AND disabled_at IS NULL',[address]);
    if(rows[0]){
      const raw=token();
      await pool.query('INSERT INTO auth_tokens(user_id,purpose,token_hash,expires_at) VALUES($1,$2,$3,$4)',
        [rows[0].id,'verify',digest(raw),newTokenExpiry(60*24)]);
      try{await sendLink(address,'Verify your SME-Plaform account','/?action=verify',raw);}
      catch(error){request.log.error(error);}
    }
    return {message:'If verification is pending, a new verification link will be sent'};
  });
  app.post('/auth/forgot-password',async(request,reply)=>{
    const parsed=z.object({email}).parse(request.body);
    const {rows}=await pool.query('SELECT id FROM users WHERE email=$1 AND disabled_at IS NULL',[normaliseEmail(parsed.email)]);
    if(rows[0]){
      const raw=token();
      await pool.query('INSERT INTO auth_tokens(user_id,purpose,token_hash,expires_at) VALUES($1,$2,$3,$4)',[rows[0].id,'reset',digest(raw),newTokenExpiry(30)]);
      try {await sendLink(normaliseEmail(parsed.email),'Reset your SME-Plaform password','/?action=reset',raw);}
      catch(error){request.log.error(error);}
    }
    return {message:'If this account exists, a reset link will be sent'};
  });
  app.post('/auth/consume-token',async(request,reply)=>{
    const data=z.object({token:z.string().min(30),purpose:z.enum(['verify','reset']),newPassword:password.optional()}).parse(request.body);
    if(data.purpose==='reset' && !data.newPassword) return reply.code(400).send({error:'New password required'});
    const hashed=data.newPassword?await hashPassword(data.newPassword):null;
    const ok=await transaction(async client=>{
      const {rows}=await client.query(`UPDATE auth_tokens SET consumed_at=now() WHERE token_hash=$1 AND purpose=$2 AND consumed_at IS NULL AND expires_at>now() RETURNING user_id`,[digest(data.token),data.purpose]);
      if(!rows[0]) return false;
      if(data.purpose==='verify') await client.query('UPDATE users SET verified_at=now() WHERE id=$1',[rows[0].user_id]);
      else {
        await client.query('UPDATE users SET password_hash=$2,failed_attempts=0,locked_until=NULL WHERE id=$1',[rows[0].user_id,hashed]);
        await client.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1',[rows[0].user_id]);
      }
      return true;
    });
    if(!ok) return reply.code(400).send({error:'Invalid or expired token'});
    return {ok:true};
  });
  app.get('/auth/export',{preHandler:requireUser},async request=>{
    const {rows:memberships}=await pool.query('SELECT organisation_id,role,active FROM memberships WHERE user_id=$1',[request.user.id]);
    return {user:{email:request.user.email},memberships};
  });
  app.post('/auth/request-deletion',{preHandler:requireUser},async(request,reply)=>{
    const result=await transaction(async client=>{
      await client.query('SELECT id FROM organisations WHERE id IN (SELECT organisation_id FROM memberships WHERE user_id=$1 AND role=\'owner\' AND active) ORDER BY id FOR UPDATE',[request.user.id]);
      const {rows}=await client.query("SELECT 1 FROM memberships m WHERE m.user_id=$1 AND m.role='owner' AND m.active AND NOT EXISTS(SELECT 1 FROM memberships x JOIN users u ON u.id=x.user_id WHERE x.organisation_id=m.organisation_id AND x.user_id<>m.user_id AND x.role='owner' AND x.active AND u.disabled_at IS NULL)",[request.user.id]);
      if(rows.length)return false;
      await client.query("INSERT INTO privacy_requests(user_id,kind) VALUES($1,'erasure') ON CONFLICT DO NOTHING",[request.user.id]);
      await client.query('UPDATE users SET disabled_at=now() WHERE id=$1',[request.user.id]);
      await client.query('UPDATE sessions SET revoked_at=now() WHERE user_id=$1',[request.user.id]);
      await client.query("INSERT INTO audit_events(actor_id,action) VALUES($1,'auth.deletion_requested')",[request.user.id]);return true;
    });
    if(!result)return reply.code(409).send({error:'Transfer organisation ownership before requesting deletion'});
    reply.clearCookie(cookieName,{path:'/'});
    return {message:'Account disabled pending retention review and deletion processing'};
  });
}
