CREATE TABLE incubation_modules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200),
 content text NOT NULL CHECK(length(content) BETWEEN 1 AND 20000),
 pathway text NOT NULL CHECK(pathway IN ('ideation','incubation','acceleration','enterprise','supplier')),
 position integer NOT NULL CHECK(position BETWEEN 1 AND 1000),
 published boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organisation_id,programme_id),
 UNIQUE(organisation_id,programme_id,position),
 FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id)
);
CREATE TABLE incubation_submissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL,
 module_id uuid NOT NULL,
 beneficiary_id uuid NOT NULL,
 response text NOT NULL CHECK(length(trim(response)) BETWEEN 1 AND 20000),
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','returned','approved')),
 feedback text NOT NULL DEFAULT '',
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(module_id,beneficiary_id),
 FOREIGN KEY(module_id,organisation_id,programme_id) REFERENCES incubation_modules(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
CREATE INDEX incubation_submissions_scope ON incubation_submissions(organisation_id,programme_id,beneficiary_id);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['incubation_modules','incubation_submissions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id = nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id = nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO edp_tenant',t);
 END LOOP;
END $$;
