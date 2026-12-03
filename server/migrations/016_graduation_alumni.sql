ALTER TABLE incubation_modules ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>0);
CREATE TABLE incubation_graduations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 issued_by uuid NOT NULL REFERENCES users(id), issued_at timestamptz NOT NULL DEFAULT now(),
 programme_name text NOT NULL, module_count integer NOT NULL CHECK(module_count>0),
 curriculum_snapshot jsonb NOT NULL CHECK(jsonb_typeof(curriculum_snapshot)='array'),
 revoked_at timestamptz, revoked_by uuid REFERENCES users(id), revocation_reason text,
 UNIQUE(organisation_id,programme_id,beneficiary_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
CREATE TABLE alumni_followups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 period date NOT NULL, revenue_cents bigint NOT NULL CHECK(revenue_cents>=0),
 jobs integer NOT NULL CHECK(jobs>=0), support_needs text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organisation_id,programme_id,beneficiary_id,period),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES incubation_graduations(organisation_id,programme_id,beneficiary_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['incubation_graduations','alumni_followups'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
GRANT UPDATE(revoked_at,revoked_by,revocation_reason) ON incubation_graduations TO edp_tenant;
