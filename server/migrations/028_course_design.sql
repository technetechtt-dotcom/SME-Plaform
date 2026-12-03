ALTER TABLE incubation_modules DROP CONSTRAINT incubation_modules_organisation_id_programme_id_position_key;
ALTER TABLE incubation_modules ADD CONSTRAINT incubation_position_unique UNIQUE(organisation_id,programme_id,position) DEFERRABLE INITIALLY IMMEDIATE;
-- Preserve the existing ON CONFLICT insert path via explicit locked existence checks.
CREATE TABLE course_library (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200),
 content text NOT NULL CHECK(length(content) BETWEEN 1 AND 20000),
 pathway text NOT NULL CHECK(pathway IN ('ideation','incubation','acceleration','enterprise','supplier')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE programme_learning_rules (
 organisation_id uuid NOT NULL, programme_id uuid NOT NULL, sequential boolean NOT NULL DEFAULT false,
 require_plans boolean NOT NULL DEFAULT false, require_assessments boolean NOT NULL DEFAULT false,
 PRIMARY KEY(organisation_id,programme_id),
 FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id)
);
CREATE TABLE module_assessments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, module_id uuid NOT NULL UNIQUE,
 questions jsonb NOT NULL CHECK(jsonb_typeof(questions)='array'), pass_mark integer NOT NULL CHECK(pass_mark BETWEEN 1 AND 100),
 UNIQUE(id,organisation_id,programme_id),
 FOREIGN KEY(module_id,organisation_id,programme_id) REFERENCES incubation_modules(id,organisation_id,programme_id)
);
CREATE TABLE module_assessment_results (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, assessment_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 score integer NOT NULL CHECK(score BETWEEN 0 AND 100), passed boolean NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(assessment_id,organisation_id,programme_id) REFERENCES module_assessments(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
CREATE INDEX module_assessment_results_lookup ON module_assessment_results(organisation_id,assessment_id,beneficiary_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['course_library','programme_learning_rules','module_assessments','module_assessment_results'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
GRANT UPDATE(sequential,require_plans,require_assessments) ON programme_learning_rules TO edp_tenant;
