// Seeds the DEDaT / DCVH / Techne Tech showcase with synthetic demo data only.
// Refuses to run unless DEMO_SEED=true so it can never be pointed at a real
// production database by accident.
//   DEMO_SEED=true node src/seed-showcase-demo.js
//
// Accounts created (all passwords: DemoOnly!2345 — demo only, .invalid mail):
//   dedat@demo.invalid       DEDaT programme official   -> government role
//   dcvh@demo.invalid        DCVH service provider      -> mentor role
//   technetech@demo.invalid  Techne Tech (Pty) Ltd      -> beneficiary (incubatee)
// The pre-existing investor demo account (investor@demo.invalid) is granted a
// due-diligence workspace so the showcase can be viewed from the investor side,
// and a public Growth Passport share link is printed for investor sharing.
import { createCipheriv, randomBytes, randomUUID } from 'node:crypto';
import { pool } from './db.js';
import { hashPassword, token, digest } from './security.js';
import { sha256 } from './document-scanner.js';
import { documentEncryptionKey } from './documents.js';

if (process.env.DEMO_SEED !== 'true') {
  console.error('Refusing to seed: set DEMO_SEED=true. This script is for the isolated demo database only.');
  process.exit(1);
}

const SLUG = 'dedat-enterprise-development-demo';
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

async function cleanDocument(orgId, ownerId, programmeId, category, filename, content) {
  const docKey = documentEncryptionKey();
  if (!docKey) throw new Error('DOCUMENT_ENCRYPTION_KEY or MFA_ENCRYPTION_KEY must be configured to seed documents');
  const documentId = randomUUID();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', docKey, iv);
  cipher.setAAD(Buffer.from(`${orgId}:${documentId}`));
  const bytes = Buffer.from(content);
  const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
  await pool.query(
    `INSERT INTO private_documents(id,organisation_id,owner_id,programme_id,category,filename,mime_type,size_bytes,ciphertext,iv,auth_tag,content_sha256,scan_status,scanner,scan_details,scanned_at)
     VALUES($1,$2,$3,$4,$5,$6,'text/plain',$7,$8,$9,$10,$11,'clean','demo-seed','{"demo":true}'::jsonb,now())`,
    [documentId, orgId, ownerId, programmeId, category, filename, bytes.length, ciphertext, iv, cipher.getAuthTag(), sha256(bytes)]
  );
  return documentId;
}

try {
  // Re-runnable: drop the previous showcase organisation (cascades to its
  // programmes, enrolments, documents, passports and workspaces).
  await pool.query('DELETE FROM organisations WHERE slug=$1', [SLUG]);

  const { rows: orgRows } = await pool.query(
    `INSERT INTO organisations(name,slug,status,brand_name,primary_color,accent_color,support_email)
     VALUES('DEDaT Enterprise Development Programme (Demo)',$1,'active','DEDaT Enterprise Development','#7c2d12','#b45309','dedat-demo@example.invalid')
     RETURNING id`,
    [SLUG]
  );
  const orgId = orgRows[0].id;

  const dedatId = await upsertUser('dedat@demo.invalid');
  const dcvhId = await upsertUser('dcvh@demo.invalid');
  const techneId = await upsertUser('technetech@demo.invalid');
  const investorId = await upsertUser('investor@demo.invalid');

  for (const [userId, role] of [[dedatId, 'government'], [dcvhId, 'mentor'], [techneId, 'beneficiary'], [investorId, 'investor']]) {
    await pool.query(
      `INSERT INTO memberships(organisation_id,user_id,role,active) VALUES($1,$2,$3,true)
       ON CONFLICT (organisation_id,user_id) DO UPDATE SET role=EXCLUDED.role,active=true`,
      [orgId, userId, role]
    );
  }

  const { rows: programmeRows } = await pool.query(
    `INSERT INTO programmes(organisation_id,name,description,status,budget_cents)
     VALUES($1,'DEDaT Digital & Creative Enterprise Incubation 2026',
       'Northern Cape enterprise development programme sponsored by the Department of Economic Development and Tourism (DEDaT), delivered with Diamond Creative Vision Hub (DCVH) as incubation service provider. Synthetic demonstration data.',
       'published',650000000)
     RETURNING id`,
    [orgId]
  );
  const programmeId = programmeRows[0].id;

  const { rows: applicationRows } = await pool.query(
    `INSERT INTO applications(organisation_id,programme_id,applicant_id,business_name,status)
     VALUES($1,$2,$3,'Techne Tech (Pty) Ltd','enrolled') RETURNING id`,
    [orgId, programmeId, techneId]
  );

  const { rows: enrolmentRows } = await pool.query(
    `INSERT INTO enrolments(organisation_id,programme_id,beneficiary_id,mentor_id,application_id)
     VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [orgId, programmeId, techneId, dcvhId, applicationRows[0].id]
  );
  const enrolmentId = enrolmentRows[0].id;

  const milestones = [
    ['Business model & value proposition validated', 'DCVH incubation onboarding: customer segments, pricing and value proposition signed off.', 'completed', -150],
    ['Brand identity & digital presence launched', 'New corporate identity, website and social channels delivered by the DCVH creative studio.', 'completed', -110],
    ['First three paying clients onboarded', 'Secured website, design-retainer and IT-support contracts with Northern Cape SMEs.', 'completed', -70],
    ['Financial systems & tax compliance in place', 'Cloud accounting, SARS eFiling, VAT registration and monthly management accounts.', 'completed', -35],
    ['Grow team to 12 and launch managed IT support offering', 'Hire two junior developers and package a monthly SME IT-support subscription.', 'open', 45],
    ['Investor readiness: data room & expansion plan', 'Complete due-diligence data room and 24-month expansion plan for Gauteng/Free State.', 'open', 75]
  ];
  for (const [title, description, status, dueInDays] of milestones) {
    await pool.query(
      `INSERT INTO development_milestones(organisation_id,enrolment_id,title,description,status,due_on)
       VALUES($1,$2,$3,$4,$5,(now()+($6||' days')::interval)::date)`,
      [orgId, enrolmentId, title, description, status, String(dueInDays)]
    );
  }

  const tasks = [
    ['Submit signed incubation agreement', 'completed', 'Agreement signed at DCVH, Kimberley campus.'],
    ['Upload CIPC registration and tax clearance', 'completed', 'CIPC 2024/118822/07; SARS tax compliance status PIN verified.'],
    ['Deliver client case study: Sol Plaatje guesthouse website', 'completed', 'Website live; client testimonial received.'],
    ['Monthly management accounts — November 2026', 'submitted', 'Uploaded to the document vault for DCVH review.'],
    ['Draft 24-month expansion plan', 'assigned', '']
  ];
  for (const [title, status, evidenceNote] of tasks) {
    await pool.query(
      `INSERT INTO tasks(organisation_id,assignee_id,title,status,evidence_note,due_at)
       VALUES($1,$2,$3,$4,$5,now()+interval '14 days')`,
      [orgId, techneId, title, status, evidenceNote]
    );
  }

  const sessions = [
    [-84, 'completed', 'Kickoff & diagnostics: reviewed Techne Tech business model, set 6-month incubation goals.'],
    [-56, 'completed', 'Brand strategy workshop: positioning for public-sector and SME ICT services.'],
    [-28, 'completed', 'Financial review: pricing, margins and cash-flow forecast for Q1 2027.'],
    [-7, 'completed', 'Investor readiness: pitch narrative, funding ask and data-room checklist.'],
    [10, 'planned', 'Expansion planning: Gauteng/Free State market entry and hiring plan.']
  ];
  for (const [inDays, status, notes] of sessions) {
    await pool.query(
      `INSERT INTO mentor_sessions(organisation_id,mentor_id,beneficiary_id,starts_at,notes,status)
       VALUES($1,$2,$3,now()+($4||' days')::interval,$5,$6)`,
      [orgId, dcvhId, techneId, String(inDays), notes, status]
    );
  }

  // Monthly trading trend for Techne Tech (cents): steady growth, jobs 6 -> 11.
  for (const [monthsAgo, revenue, expenses, jobs] of [[5, 18400000, 13100000, 6], [4, 20900000, 14400000, 7], [3, 23600000, 15800000, 8], [2, 26800000, 17600000, 9], [1, 30100000, 19400000, 10], [0, 33800000, 21200000, 11]]) {
    await pool.query(
      `INSERT INTO monthly_returns(organisation_id,user_id,period,revenue_cents,expenses_cents,jobs)
       VALUES($1,$2,(date_trunc('month',now())-($3||' months')::interval)::date,$4,$5,$6)
       ON CONFLICT (organisation_id,user_id,period) DO NOTHING`,
      [orgId, techneId, String(monthsAgo), revenue, expenses, jobs]
    );
  }

  const observations = [
    ['2026-02-01', 'baseline', 55200000, 40100000, 6, 'Baseline diagnostic verified by DCVH against bank statements and payroll.'],
    ['2026-05-01', 'followup', 68900000, 47900000, 8, 'Q2 review: two new retainer clients; payroll records sighted.'],
    ['2026-08-01', 'followup', 80300000, 54100000, 10, 'Q3 review: managed IT pilot launched; invoices sampled.'],
    ['2026-11-01', 'followup', 90700000, 58200000, 11, 'Q4 review: revenue run-rate R338k/month; 11 staff confirmed.']
  ];
  for (const [period, kind, revenue, expenses, employees, note] of observations) {
    await pool.query(
      `INSERT INTO growth_observations(organisation_id,enrolment_id,period,kind,revenue_cents,expenses_cents,employees,evidence_note,submitted_by,evidence_level,reviewed_by,review_note,reviewed_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,2,$10,'Verified by DCVH mentor against source documents.',now())
       ON CONFLICT (enrolment_id,period) DO NOTHING`,
      [orgId, enrolmentId, period, kind, revenue, expenses, employees, note, techneId, dcvhId]
    );
  }

  const interventions = [
    ['DCVH incubation: business diagnostics & growth coaching', 18000000, 'active', 'Monthly mentor sessions; milestones on track.'],
    ['Brand identity & digital marketing sprint (DCVH creative studio)', 9500000, 'completed', 'Identity, website and campaign assets delivered.'],
    ['Financial management & compliance coaching', 7200000, 'completed', 'Cloud accounting implemented; VAT registered; management accounts monthly.']
  ];
  for (const [description, cost, status, outcome] of interventions) {
    await pool.query(
      `INSERT INTO growth_interventions(organisation_id,enrolment_id,description,cost_cents,status,outcome_note,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [orgId, enrolmentId, description, cost, status, outcome, dcvhId]
    );
  }

  await pool.query(
    `INSERT INTO milestone_signoffs(organisation_id,programme_id,amount_cents,status,decided_by,decided_at)
     VALUES($1,$2,35000000,'approved',$3,now())`,
    [orgId, programmeId, dedatId]
  );

  const pitchDoc = await cleanDocument(orgId, techneId, programmeId, 'pitch', 'technetech-pitch-deck.txt',
    'Techne Tech (Pty) Ltd — Investor Pitch (Synthetic Demo)\nKimberley-based digital technology & creative services. Raising R2.5m to expand managed IT support and creative studio capacity across the Northern Cape, Free State and Gauteng. 11 staff, R338k monthly revenue run-rate, growing 12% quarter on quarter. Not a real business record.');
  const accountsDoc = await cleanDocument(orgId, techneId, programmeId, 'financials', 'technetech-management-accounts-fy2026.txt',
    'Techne Tech (Pty) Ltd — Management Accounts FY2026 (Synthetic Demo)\nRevenue R2.91m, gross margin 38%, net profit R412k. Monthly revenue grew from R184k to R338k over the last six months. Not a real business record.');
  const planDoc = await cleanDocument(orgId, techneId, programmeId, 'business-plan', 'technetech-business-plan-2027.txt',
    'Techne Tech (Pty) Ltd — Business Plan 2027 (Synthetic Demo)\n24-month plan: grow managed IT subscriptions to 40 SME clients, add 6 jobs, open a satellite studio in Bloemfontein. Funding sought R2.5m (45% equipment & studio, 35% working capital, 20% market expansion). Not a real business record.');
  const complianceDoc = await cleanDocument(orgId, techneId, programmeId, 'compliance', 'technetech-cipc-tax-compliance.txt',
    'Techne Tech (Pty) Ltd — Compliance Summary (Synthetic Demo)\nCIPC registration 2024/118822/07, SARS tax compliance status: good standing, B-BBEE Level 4 contributor (EME). Not a real business record.');

  await pool.query(
    `INSERT INTO investment_profiles(organisation_id,enrolment_id,summary,sector,funding_cents,status)
     VALUES($1,$2,$3,'ICT & digital creative services',250000000,'published')`,
    [orgId, enrolmentId,
      'Techne Tech (Pty) Ltd is a Kimberley-based digital technology and creative services company incubated at Diamond Creative Vision Hub under the DEDaT enterprise development programme. It provides software development, brand/digital design and managed IT support to SMEs and public-sector clients. Revenue run-rate R338k/month (from R184k six months ago), 11 staff, three anchor retainer clients. Seeking R2.5m growth capital to expand managed IT subscriptions and open a Free State satellite studio, creating 6 additional jobs.']
  );

  const { rows: passportRows } = await pool.query(
    `INSERT INTO growth_passports(organisation_id,beneficiary_id,programme_id,version,status,business_name,sector,province,summary,employees,annual_revenue_cents,funding_sought_cents,impact,created_by,published_at)
     VALUES($1,$2,$3,1,'published','Techne Tech (Pty) Ltd','ICT & digital creative services','Northern Cape',
       'Digital technology and creative services company incubated by DCVH under the DEDaT programme: software development, brand/digital design and managed IT support for SMEs and public-sector clients. Six-month revenue growth from R184k to R338k per month, team grown from 6 to 11.',
       11,291000000,250000000,
       '{"jobs":11,"jobsCreatedDuringIncubation":5,"smeClients":17,"publicSectorClients":3,"province":"Northern Cape","incubationProvider":"Diamond Creative Vision Hub (DCVH)","programmeSponsor":"DEDaT"}'::jsonb,$4,now())
     RETURNING id`,
    [orgId, techneId, programmeId, dedatId]
  );
  const passportId = passportRows[0].id;

  const shareToken = token();
  await pool.query(
    `INSERT INTO passport_shares(passport_id,recipient_email,token_hash,scopes,expires_at,created_by)
     VALUES($1,'investor@demo.invalid',$2,ARRAY['profile','financials','compliance','documents','analytics','impact'],now()+interval '90 days',$3)`,
    [passportId, digest(shareToken), dedatId]
  );

  const { rows: workspaceRows } = await pool.query(
    `INSERT INTO investor_workspaces(organisation_id,programme_id,beneficiary_id,name,created_by)
     VALUES($1,$2,$3,'Techne Tech — investor due diligence (Demo)',$4) RETURNING id`,
    [orgId, programmeId, techneId, dedatId]
  );
  const workspaceId = workspaceRows[0].id;
  await pool.query(
    `INSERT INTO investor_workspace_access(workspace_id,investor_user_id,email,access_role,scopes,invited_by)
     VALUES($1,$2,'investor@demo.invalid','lead',ARRAY['profile','financials','compliance','documents','analytics','impact'],$3)
     ON CONFLICT (workspace_id,email) DO UPDATE SET revoked_at=NULL`,
    [workspaceId, investorId, dedatId]
  );
  const diligence = [
    [pitchDoc, 'Pitch & company profile', 'Techne Tech investor pitch deck', 'approved'],
    [accountsDoc, 'Financials', 'Management accounts FY2026', 'approved'],
    [planDoc, 'Business plan', 'Business plan & 24-month expansion plan 2027', 'under_review'],
    [complianceDoc, 'Compliance', 'CIPC registration & SARS tax compliance', 'approved'],
    [null, 'Client contracts', 'Top-3 client retainer contracts', 'requested']
  ];
  for (const [documentId, category, title, status] of diligence) {
    await pool.query(
      `INSERT INTO due_diligence_items(workspace_id,document_id,category,title,status,requested_by,reviewed_by,reviewed_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $5='approved' THEN now() ELSE NULL END)`,
      [workspaceId, documentId, category, title, status, dedatId, status === 'requested' ? null : dedatId]
    );
  }

  console.log('Showcase seed complete.');
  console.log('Organisation:', orgId, '| Programme:', programmeId, '| Enrolment:', enrolmentId, '| Passport:', passportId);
  console.log('Accounts (password DemoOnly!2345):');
  console.log('  DEDaT (government):      dedat@demo.invalid');
  console.log('  DCVH (mentor/provider):  dcvh@demo.invalid');
  console.log('  Techne Tech (incubatee): technetech@demo.invalid');
  console.log('  Investor (existing):     investor@demo.invalid — due-diligence workspace granted');
  console.log('Public Growth Passport share path: /shared-passport/' + shareToken);
} finally {
  await pool.end();
}
