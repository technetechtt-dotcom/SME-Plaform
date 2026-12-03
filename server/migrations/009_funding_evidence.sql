ALTER TABLE development_milestones ADD CONSTRAINT milestone_tenant_key UNIQUE(id,organisation_id);
ALTER TABLE private_documents ADD CONSTRAINT document_tenant_key UNIQUE(id,organisation_id);
CREATE TABLE milestone_evidence(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, milestone_id uuid NOT NULL,
 submitted_by uuid NOT NULL REFERENCES users(id), document_id uuid NOT NULL, note text NOT NULL,
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','approved','returned')),
 reviewed_by uuid REFERENCES users(id), review_note text, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organisation_id), FOREIGN KEY(milestone_id,organisation_id) REFERENCES development_milestones(id,organisation_id),
 FOREIGN KEY(document_id,organisation_id) REFERENCES private_documents(id,organisation_id)
);
CREATE UNIQUE INDEX one_approved_milestone_evidence ON milestone_evidence(milestone_id) WHERE status='approved';
ALTER TABLE milestone_signoffs ADD COLUMN evidence_id uuid;
ALTER TABLE milestone_signoffs ADD COLUMN conflict_declaration text;
ALTER TABLE milestone_signoffs ADD FOREIGN KEY(evidence_id,organisation_id) REFERENCES milestone_evidence(id,organisation_id);
CREATE UNIQUE INDEX signoff_evidence_once ON milestone_signoffs(evidence_id) WHERE evidence_id IS NOT NULL AND status IN ('requested','approved');
GRANT SELECT,INSERT,UPDATE ON milestone_evidence TO edp_tenant;
ALTER TABLE milestone_evidence ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON milestone_evidence TO edp_tenant USING (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
