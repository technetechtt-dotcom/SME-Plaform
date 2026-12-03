CREATE TABLE IF NOT EXISTS enrolments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL, beneficiary_id uuid NOT NULL, mentor_id uuid,
 application_id uuid UNIQUE REFERENCES applications(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organisation_id,programme_id,beneficiary_id), UNIQUE(id,organisation_id),
 FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id),
 FOREIGN KEY(organisation_id,beneficiary_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(organisation_id,mentor_id) REFERENCES memberships(organisation_id,user_id)
);
INSERT INTO enrolments(organisation_id,programme_id,beneficiary_id,application_id)
 SELECT organisation_id,programme_id,applicant_id,id FROM applications WHERE status='enrolled'
 ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS enrolments_mentor_idx ON enrolments(organisation_id,mentor_id,beneficiary_id);
CREATE TABLE IF NOT EXISTS development_milestones(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200), description text NOT NULL DEFAULT '',
 due_on date, status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS evidence_note text NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS review_note text NOT NULL DEFAULT '';
