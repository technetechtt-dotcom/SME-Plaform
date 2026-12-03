// Seeds the ISOLATED investor demonstration database with synthetic data only.
// Refuses to run unless DEMO_SEED=true so it can never be pointed at a real
// production database by accident.
//   DEMO_SEED=true node src/seed-investor-demo.js
import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { hashPassword } from './security.js';
import { sha256 } from './document-scanner.js';
import { documentEncryptionKey } from './documents.js';

if (process.env.DEMO_SEED !== 'true') {
  console.error('Refusing to seed: set DEMO_SEED=true. This script is for the isolated demo database only.');
  process.exit(1);
}

const passwordHash = await hashPassword('DemoOnly!2345');

async function upsertUser(email) {
  const { rows } = await pool.query(
    `INSERT INTO users(email,password_hash,verified_at) VALUES($1,$2,now())
     ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash,verified_at=now(),disabled_at=NULL
     RETURNING id`,
    [email, passwordHash]
  );
  return rows[0].id;
}

try {
  const { rows: orgRows } = await pool.query(
    `INSERT INTO organisations(name,slug,status,brand_name,primary_color,accent_color,support_email)
     VALUES('Demo Growth Fund (Synthetic)','demo-growth-fund','active','Demo Growth Fund','#14532d','#2563eb','demo@example.invalid')
     ON CONFLICT (slug) DO UPDATE SET status='active' RETURNING id`
  );
  const orgId = orgRows[0].id;
  const ownerId = await upsertUser('owner@demo.invalid');
  const smeId = await upsertUser('sme@demo.invalid');
  const investorId = await upsertUser('investor@demo.invalid');

  for (const [userId, role] of [[ownerId, 'owner'], [smeId, 'beneficiary'], [investorId, 'investor']]) {
    await pool.query(
      `INSERT INTO memberships(organisation_id,user_id,role,active) VALUES($1,$2,$3,true)
       ON CONFLICT (organisation_id,user_id) DO UPDATE SET role=EXCLUDED.role,active=true`,
      [orgId, userId, role]
    );
  }

  const { rows: programmeRows } = await pool.query(
    `INSERT INTO programmes(organisation_id,name,description,status,budget_cents)
     VALUES($1,'Synthetic SME Growth Cohort 2026','Demonstration programme with fictional beneficiaries.','published',250000000)
     RETURNING id`,
    [orgId]
  );
  const programmeId = programmeRows[0].id;

  for (const [monthsAgo, revenue, expenses, jobs] of [[5, 32000000, 21000000, 18], [4, 35500000, 22400000, 20], [3, 38900000, 23900000, 22], [2, 41000000, 25000000, 24], [1, 44200000, 26100000, 24]]) {
    await pool.query(
      `INSERT INTO monthly_returns(organisation_id,user_id,period,revenue_cents,expenses_cents,jobs)
       VALUES($1,$2,(date_trunc('month',now())-($3||' months')::interval)::date,$4,$5,$6)
       ON CONFLICT (organisation_id,user_id,period) DO NOTHING`,
      [orgId, smeId, String(monthsAgo), revenue, expenses, jobs]
    );
  }

  const documentContent = Buffer.from('Synthetic demo evidence document. Not a real business record.');
  const docKey = documentEncryptionKey();
  if (!docKey) throw new Error('DOCUMENT_ENCRYPTION_KEY or MFA_ENCRYPTION_KEY must be configured to seed documents');
  const documentId = randomUUID();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', docKey, iv);
  cipher.setAAD(Buffer.from(`${orgId}:${documentId}`));
  const ciphertext = Buffer.concat([cipher.update(documentContent), cipher.final()]);
  await pool.query(
    `INSERT INTO private_documents(id,organisation_id,owner_id,programme_id,category,filename,mime_type,size_bytes,ciphertext,iv,auth_tag,content_sha256,scan_status,scanner,scan_details,scanned_at)
     VALUES($1,$2,$3,$4,'financials','demo-management-accounts.txt','text/plain',$5,$6,$7,$8,$9,'clean','demo-seed','{"demo":true}'::jsonb,now())`,
    [documentId, orgId, smeId, programmeId, documentContent.length, ciphertext, iv, cipher.getAuthTag(), sha256(documentContent)]
  );

  const { rows: passportRows } = await pool.query(
    `INSERT INTO growth_passports(organisation_id,beneficiary_id,programme_id,version,status,business_name,sector,province,summary,employees,annual_revenue_cents,funding_sought_cents,impact,created_by,published_at)
     VALUES($1,$2,$3,1,'published','Kaya Solar Installations (Demo)','Renewable energy','Gauteng',
       'Fictional rooftop-solar installer used only for investor demonstrations.',24,480000000,150000000,
       '{"jobs":24,"householdsPowered":380,"co2AvoidedTonnes":96}'::jsonb,$4,now()) RETURNING id`,
    [orgId, smeId, programmeId, ownerId]
  );

  const { rows: workspaceRows } = await pool.query(
    `INSERT INTO investor_workspaces(organisation_id,programme_id,beneficiary_id,name,created_by)
     VALUES($1,$2,$3,'Demo due-diligence room',$4) RETURNING id`,
    [orgId, programmeId, smeId, ownerId]
  );
  await pool.query(
    `INSERT INTO investor_workspace_access(workspace_id,investor_user_id,email,access_role,scopes,invited_by)
     VALUES($1,$2,'investor@demo.invalid','lead',ARRAY['profile','financials','compliance','documents','analytics','impact'],$3)
     ON CONFLICT (workspace_id,email) DO UPDATE SET revoked_at=NULL`,
    [workspaceRows[0].id, investorId, ownerId]
  );

  console.log('Demo seed complete.');
  console.log('Organisation:', orgId, 'Passport:', passportRows[0].id);
  console.log('Logins (password DemoOnly!2345): owner@demo.invalid, sme@demo.invalid, investor@demo.invalid');
  console.log('NOTE: the owner is a privileged account and must complete MFA setup on first sign-in.');
} finally {
  await pool.end();
}
