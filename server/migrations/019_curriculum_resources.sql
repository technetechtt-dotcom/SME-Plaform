CREATE TABLE learning_quizzes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, module_id uuid NOT NULL,
 question text NOT NULL, choices jsonb NOT NULL CHECK(jsonb_typeof(choices)='array'), correct integer NOT NULL CHECK(correct BETWEEN 0 AND 3),
 UNIQUE(module_id), UNIQUE(id,organisation_id,programme_id),
 FOREIGN KEY(module_id,organisation_id,programme_id) REFERENCES incubation_modules(id,organisation_id,programme_id)
);
CREATE TABLE learning_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, quiz_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 answer integer NOT NULL CHECK(answer BETWEEN 0 AND 3), passed boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(quiz_id,beneficiary_id),
 FOREIGN KEY(quiz_id,organisation_id,programme_id) REFERENCES learning_quizzes(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
ALTER TABLE incubation_modules ADD COLUMN media_url text;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['learning_quizzes','learning_attempts'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
