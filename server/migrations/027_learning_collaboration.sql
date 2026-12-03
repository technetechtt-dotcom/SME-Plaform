CREATE TABLE cohort_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, enrolment_id uuid,
 sender_id uuid NOT NULL REFERENCES users(id), body text NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
CREATE INDEX cohort_messages_scope ON cohort_messages(organisation_id,programme_id,created_at DESC);
CREATE TABLE development_plan_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id), title text NOT NULL,
 objective text NOT NULL, actions text NOT NULL, indicator text NOT NULL, baseline text NOT NULL, target text NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mentoring_slots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, mentor_id uuid NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, enrolment_id uuid,
 status text NOT NULL DEFAULT 'available' CHECK(status IN ('available','booked','completed','cancelled')),
 CHECK(ends_at>starts_at), FOREIGN KEY(organisation_id,mentor_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id),
 UNIQUE(organisation_id,mentor_id,starts_at)
);
CREATE TABLE workshop_attendance (
 organisation_id uuid NOT NULL, programme_id uuid NOT NULL, event_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 recorded_by uuid NOT NULL REFERENCES users(id), attended boolean NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(event_id,beneficiary_id),
 FOREIGN KEY(event_id,organisation_id,programme_id) REFERENCES programme_events(id,organisation_id,programme_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['cohort_messages','development_plan_templates','mentoring_slots','workshop_attendance'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO edp_tenant',t);
 END LOOP;
END $$;
GRANT UPDATE(status,enrolment_id) ON mentoring_slots TO edp_tenant;
GRANT UPDATE(attended,recorded_by,recorded_at) ON workshop_attendance TO edp_tenant;
