-- Production platform expansion: MFA, secure documents, privacy administration,
-- investor workspaces, Growth Passports, subscriptions, billing, support and onboarding.

ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS brand_name text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS primary_color text NOT NULL DEFAULT '#0f4c81',
  ADD COLUMN IF NOT EXISTS accent_color text NOT NULL DEFAULT '#f59e0b',
  ADD COLUMN IF NOT EXISTS support_email text,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='organisations_primary_color_hex') THEN
    ALTER TABLE organisations ADD CONSTRAINT organisations_primary_color_hex CHECK (primary_color ~ '^#[0-9a-fA-F]{6}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='organisations_accent_color_hex') THEN
    ALTER TABLE organisations ADD CONSTRAINT organisations_accent_color_hex CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$');
  END IF;
END $$;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS mfa_pending_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS mfa_secret_encrypted text,
  ADD COLUMN IF NOT EXISTS mfa_enabled_at timestamptz;

ALTER TABLE sessions
  ADD COLUMN IF NOT EXISTS mfa_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS auth_strength text NOT NULL DEFAULT 'password';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='sessions_auth_strength_check') THEN
    ALTER TABLE sessions ADD CONSTRAINT sessions_auth_strength_check CHECK (auth_strength IN ('password','mfa'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS user_mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, code_hash)
);
CREATE INDEX IF NOT EXISTS user_mfa_recovery_codes_user_idx ON user_mfa_recovery_codes(user_id, used_at);

-- privacy_requests is created by migration 005 and extended by migration 012;
-- the encrypted document store is private_documents (005), extended with
-- malware-scanning columns by migration 012. They are not recreated here.

-- Investor is a restricted tenant role. It only receives data through the
-- dedicated investor endpoints and explicit workspace/passport grants.
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner','admin','mentor','beneficiary','viewer','investor'));
ALTER TABLE invitations DROP CONSTRAINT IF EXISTS invitations_role_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_role_check
  CHECK (role IN ('admin','mentor','beneficiary','viewer','investor'));

CREATE TABLE IF NOT EXISTS investor_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id uuid REFERENCES programmes(id) ON DELETE SET NULL,
  beneficiary_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 200),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','revoked')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS investor_workspaces_tenant_idx ON investor_workspaces(organisation_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS investor_workspace_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES investor_workspaces(id) ON DELETE CASCADE,
  investor_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  access_role text NOT NULL DEFAULT 'viewer' CHECK (access_role IN ('lead','analyst','viewer')),
  scopes text[] NOT NULL DEFAULT ARRAY['profile','analytics']::text[],
  expires_at timestamptz,
  revoked_at timestamptz,
  invited_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id, email)
);
CREATE INDEX IF NOT EXISTS investor_workspace_access_user_idx ON investor_workspace_access(investor_user_id, revoked_at);

CREATE TABLE IF NOT EXISTS due_diligence_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES investor_workspaces(id) ON DELETE CASCADE,
  document_id uuid,
  category text NOT NULL CHECK (length(trim(category)) BETWEEN 2 AND 80),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 200),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','uploaded','under_review','approved','rejected')),
  notes text NOT NULL DEFAULT '',
  requested_by uuid NOT NULL REFERENCES users(id),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS due_diligence_workspace_idx ON due_diligence_items(workspace_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS growth_passports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  beneficiary_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  programme_id uuid REFERENCES programmes(id) ON DELETE SET NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  business_name text NOT NULL,
  sector text NOT NULL DEFAULT '',
  province text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  employees integer NOT NULL DEFAULT 0 CHECK (employees >= 0),
  annual_revenue_cents bigint NOT NULL DEFAULT 0 CHECK (annual_revenue_cents >= 0),
  funding_sought_cents bigint NOT NULL DEFAULT 0 CHECK (funding_sought_cents >= 0),
  impact jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id, beneficiary_id, programme_id, version)
);
CREATE INDEX IF NOT EXISTS growth_passports_tenant_idx ON growth_passports(organisation_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS passport_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  passport_id uuid NOT NULL REFERENCES growth_passports(id) ON DELETE CASCADE,
  recipient_email text NOT NULL,
  recipient_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL CHECK (scopes <@ ARRAY['profile','financials','compliance','documents','analytics','impact']::text[]),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  last_accessed_at timestamptz,
  access_count integer NOT NULL DEFAULT 0 CHECK (access_count >= 0),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS passport_shares_passport_idx ON passport_shares(passport_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9-]{2,60}$'),
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_cents bigint NOT NULL CHECK (price_cents >= 0),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  billing_interval text NOT NULL CHECK (billing_interval IN ('month','year')),
  trial_days integer NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90),
  seat_limit integer CHECK (seat_limit IS NULL OR seat_limit > 0),
  programme_limit integer CHECK (programme_limit IS NULL OR programme_limit > 0),
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO subscription_plans(code,name,description,price_cents,billing_interval,trial_days,seat_limit,programme_limit,features)
VALUES
 ('starter','Starter','For emerging enterprise-development teams',149900,'month',14,10,3,'["Programmes","Applications","Tasks","Email support"]'::jsonb),
 ('growth','Growth','For multi-programme organisations and mentors',399900,'month',14,50,15,'["Investor workspaces","Growth Passports","Exports","Priority support"]'::jsonb),
 ('institution','Institution','For funders, DFIs and national programmes',999900,'month',30,NULL,NULL,'["Institutional analytics","Due diligence","API access","Dedicated support"]'::jsonb)
ON CONFLICT(code) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description,price_cents=EXCLUDED.price_cents,
 billing_interval=EXCLUDED.billing_interval,trial_days=EXCLUDED.trial_days,seat_limit=EXCLUDED.seat_limit,
 programme_limit=EXCLUDED.programme_limit,features=EXCLUDED.features,active=true;

CREATE TABLE IF NOT EXISTS organisation_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES subscription_plans(id),
  status text NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing','active','past_due','cancelled','expired')),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz NOT NULL,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  external_customer_id text,
  external_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_org_status_idx ON organisation_subscriptions(organisation_id, status, current_period_end DESC);

CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES organisation_subscriptions(id) ON DELETE SET NULL,
  number text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('draft','open','paid','void','uncollectible')),
  currency char(3) NOT NULL DEFAULT 'ZAR',
  subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  due_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  issued_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  billing_email text,
  external_invoice_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS invoices_org_status_idx ON invoices(organisation_id, status, issued_at DESC);

CREATE TABLE IF NOT EXISTS invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity numeric(12,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_amount_cents bigint NOT NULL CHECK (unit_amount_cents >= 0),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0)
);

CREATE TABLE IF NOT EXISTS payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES organisations(id) ON DELETE SET NULL,
  invoice_id uuid REFERENCES invoices(id) ON DELETE SET NULL,
  provider text NOT NULL,
  external_event_id text NOT NULL,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider, external_event_id)
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES organisations(id) ON DELETE SET NULL,
  requester_id uuid NOT NULL REFERENCES users(id),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 200),
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general','billing','technical','privacy','onboarding','investor')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')),
  assigned_to uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS support_tickets_org_status_idx ON support_tickets(organisation_id,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_requester_idx ON support_tickets(requester_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 10000),
  internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages(ticket_id,created_at);

CREATE TABLE IF NOT EXISTS onboarding_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  task_key text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','skipped')),
  completed_by uuid REFERENCES users(id),
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(organisation_id, task_key)
);

-- Database privilege separation. Runtime receives only the grants needed by the
-- API; reporting is read-only; platform operations use a separate login in
-- deployment (DATABASE_ADMIN_URL) and never the migration owner at runtime.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_runtime') THEN CREATE ROLE sme_runtime NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_readonly') THEN CREATE ROLE sme_readonly NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_platform_operator') THEN CREATE ROLE sme_platform_operator NOLOGIN; END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Database roles must be pre-created by the DBA: sme_runtime, sme_readonly, sme_platform_operator';
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_runtime') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC';
    EXECUTE 'GRANT USAGE ON SCHEMA public TO sme_runtime, sme_readonly, sme_platform_operator';
    EXECUTE 'GRANT SELECT,INSERT,UPDATE ON organisations,users,memberships,sessions,auth_tokens,invitations,programmes,applications,tasks,mentor_sessions,monthly_returns,milestone_signoffs,investor_workspaces,investor_workspace_access,due_diligence_items,growth_passports,passport_shares,organisation_subscriptions,invoices,invoice_items,payment_events,support_tickets,support_messages,onboarding_tasks TO sme_runtime';
    EXECUTE 'GRANT INSERT,SELECT ON ledger_entries,audit_events TO sme_runtime';
    EXECUTE 'GRANT SELECT ON subscription_plans TO sme_runtime';
    EXECUTE 'GRANT INSERT,SELECT,UPDATE ON user_mfa_recovery_codes TO sme_runtime';
    EXECUTE 'GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO sme_runtime';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_readonly') THEN
    EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO sme_readonly';
    EXECUTE 'REVOKE SELECT ON users FROM sme_readonly';
    EXECUTE 'GRANT SELECT (id,email,verified_at,disabled_at,mfa_enabled_at,created_at) ON users TO sme_readonly';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_platform_operator') THEN
    EXECUTE 'GRANT SELECT,INSERT,UPDATE ON organisations,platform_admins,support_tickets,support_messages,invoices,organisation_subscriptions TO sme_platform_operator';
    EXECUTE 'GRANT SELECT,UPDATE ON users,sessions TO sme_platform_operator';
    EXECUTE 'GRANT INSERT,SELECT ON audit_events TO sme_platform_operator';
  END IF;
END $$;

-- New tenant tables use RLS. API code sets app.organisation_id and app.user_id
-- inside tenant transactions; the migration owner is unaffected during setup.
ALTER TABLE investor_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE investor_workspace_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE due_diligence_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE growth_passports ENABLE ROW LEVEL SECURITY;
ALTER TABLE passport_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisation_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_tasks ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='investor_workspaces' AND policyname='investor_workspaces_tenant_isolation') THEN
    CREATE POLICY investor_workspaces_tenant_isolation ON investor_workspaces
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='growth_passports' AND policyname='growth_passports_tenant_isolation') THEN
    CREATE POLICY growth_passports_tenant_isolation ON growth_passports
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='organisation_subscriptions' AND policyname='subscriptions_tenant_isolation') THEN
    CREATE POLICY subscriptions_tenant_isolation ON organisation_subscriptions
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='invoices' AND policyname='invoices_tenant_isolation') THEN
    CREATE POLICY invoices_tenant_isolation ON invoices
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='support_tickets' AND policyname='support_tickets_tenant_isolation') THEN
    CREATE POLICY support_tickets_tenant_isolation ON support_tickets
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='onboarding_tasks' AND policyname='onboarding_tenant_isolation') THEN
    CREATE POLICY onboarding_tenant_isolation ON onboarding_tasks
      USING (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid)
      WITH CHECK (organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='investor_workspace_access' AND policyname='investor_access_tenant_isolation') THEN
    CREATE POLICY investor_access_tenant_isolation ON investor_workspace_access
      USING (EXISTS (SELECT 1 FROM investor_workspaces w WHERE w.id=workspace_id
        AND w.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid))
      WITH CHECK (EXISTS (SELECT 1 FROM investor_workspaces w WHERE w.id=workspace_id
        AND w.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='due_diligence_items' AND policyname='due_diligence_tenant_isolation') THEN
    CREATE POLICY due_diligence_tenant_isolation ON due_diligence_items
      USING (EXISTS (SELECT 1 FROM investor_workspaces w WHERE w.id=workspace_id
        AND w.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid))
      WITH CHECK (EXISTS (SELECT 1 FROM investor_workspaces w WHERE w.id=workspace_id
        AND w.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='passport_shares' AND policyname='passport_shares_tenant_isolation') THEN
    CREATE POLICY passport_shares_tenant_isolation ON passport_shares
      USING (EXISTS (SELECT 1 FROM growth_passports p WHERE p.id=passport_id
        AND p.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid))
      WITH CHECK (EXISTS (SELECT 1 FROM growth_passports p WHERE p.id=passport_id
        AND p.organisation_id = nullif(current_setting('app.organisation_id', true),'')::uuid));
  END IF;
END $$;
