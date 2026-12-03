CREATE TABLE mentor_learning_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, beneficiary_id uuid NOT NULL, module_id uuid NOT NULL,
 assigned_by uuid NOT NULL REFERENCES users(id), due_on date NOT NULL, instructions text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(module_id,beneficiary_id),
 FOREIGN KEY(module_id,organisation_id,programme_id) REFERENCES incubation_modules(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
CREATE TABLE mentor_development_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL,
 title text NOT NULL, objective text NOT NULL, actions text NOT NULL, indicator text NOT NULL, baseline text NOT NULL, target text NOT NULL, due_on date NOT NULL,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','submitted','returned','completed','cancelled')),
 evidence text NOT NULL DEFAULT '', feedback text NOT NULL DEFAULT '', created_by uuid NOT NULL REFERENCES users(id),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['mentor_learning_assignments','mentor_development_plans'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
GRANT UPDATE(status,evidence,feedback,revision,updated_at) ON mentor_development_plans TO edp_tenant;
