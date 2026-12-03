CREATE TABLE growth_observations(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL,
 period date NOT NULL, kind text NOT NULL CHECK(kind IN ('baseline','followup')),
 revenue_cents bigint NOT NULL CHECK(revenue_cents>=0), expenses_cents bigint NOT NULL CHECK(expenses_cents>=0), employees integer NOT NULL CHECK(employees>=0),
 evidence_note text NOT NULL DEFAULT '', submitted_by uuid NOT NULL REFERENCES users(id),
 evidence_level integer NOT NULL DEFAULT 0 CHECK(evidence_level BETWEEN 0 AND 2), reviewed_by uuid REFERENCES users(id), review_note text, reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(enrolment_id,period),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
CREATE UNIQUE INDEX growth_one_baseline ON growth_observations(enrolment_id) WHERE kind='baseline';
CREATE TABLE growth_interventions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL,
 description text NOT NULL, cost_cents bigint NOT NULL DEFAULT 0 CHECK(cost_cents>=0),
 status text NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','active','completed','cancelled')),
 outcome_note text, created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['growth_observations','growth_interventions'] LOOP
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO edp_tenant',t);
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
