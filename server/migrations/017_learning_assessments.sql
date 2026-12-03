CREATE TABLE development_review (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL,
 workbook_id uuid NOT NULL REFERENCES enterprise_workbooks(id), revision integer NOT NULL CHECK(revision>0),
 reviewer_id uuid NOT NULL REFERENCES users(id), decision text NOT NULL CHECK(decision IN ('approved','returned')),
 feedback text NOT NULL CHECK(length(trim(feedback)) BETWEEN 1 AND 4000), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(workbook_id,revision)
);
CREATE TABLE programme_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL,
 title text NOT NULL, description text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 venue text NOT NULL, status text NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','cancelled')),
 CHECK(ends_at>starts_at), FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id),
 UNIQUE(id,organisation_id,programme_id)
);
CREATE TABLE programme_event_rsvps (
 organisation_id uuid NOT NULL, programme_id uuid NOT NULL,event_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 PRIMARY KEY(event_id,beneficiary_id),
 FOREIGN KEY(event_id,organisation_id,programme_id) REFERENCES programme_events(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['development_review','programme_events','programme_event_rsvps'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
GRANT UPDATE(status) ON programme_events TO edp_tenant;
GRANT DELETE ON programme_event_rsvps TO edp_tenant;
