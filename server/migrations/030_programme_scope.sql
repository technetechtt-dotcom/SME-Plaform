ALTER TABLE tasks ADD COLUMN enrolment_id uuid;
ALTER TABLE mentor_sessions ADD COLUMN enrolment_id uuid;
ALTER TABLE tasks ADD CONSTRAINT tasks_enrolment_fk FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id);
ALTER TABLE mentor_sessions ADD CONSTRAINT sessions_enrolment_fk FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id);
UPDATE tasks t SET enrolment_id=(SELECT e.id FROM enrolments e WHERE e.organisation_id=t.organisation_id AND e.beneficiary_id=t.assignee_id LIMIT 1) WHERE (SELECT count(*) FROM enrolments e WHERE e.organisation_id=t.organisation_id AND e.beneficiary_id=t.assignee_id)=1;
UPDATE mentor_sessions s SET enrolment_id=(SELECT e.id FROM enrolments e WHERE e.organisation_id=s.organisation_id AND e.beneficiary_id=s.beneficiary_id AND e.mentor_id=s.mentor_id LIMIT 1) WHERE (SELECT count(*) FROM enrolments e WHERE e.organisation_id=s.organisation_id AND e.beneficiary_id=s.beneficiary_id AND e.mentor_id=s.mentor_id)=1;
CREATE INDEX tasks_enrolment_lookup ON tasks(organisation_id,enrolment_id);
CREATE INDEX sessions_enrolment_lookup ON mentor_sessions(organisation_id,enrolment_id);
CREATE INDEX appointment_access_lookup ON provider_appointments(organisation_id,programme_id,provider_id,status,starts_on,ends_on);
-- No retroactive appointment is fabricated. Existing assignments remain available for administrators to reconcile.
CREATE POLICY provider_active_enrolments ON enrolments AS RESTRICTIVE FOR SELECT TO edp_tenant USING (
 COALESCE(current_setting('app.actor_role',true),'')<>'mentor' OR
 (mentor_id=nullif(current_setting('app.user_id',true),'')::uuid AND EXISTS(
 SELECT 1 FROM provider_appointments a JOIN programmes p ON p.id=a.programme_id AND p.organisation_id=a.organisation_id
 WHERE a.organisation_id=enrolments.organisation_id AND a.programme_id=enrolments.programme_id AND a.provider_id=enrolments.mentor_id AND a.status='accepted' AND current_date BETWEEN a.starts_on AND a.ends_on AND p.status<>'archived'
 ))
);
