CREATE TABLE enterprise_workbooks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL,
 programme_id uuid NOT NULL,
 beneficiary_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('canvas','diagnostic','finance','growth_plan')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organisation_id,programme_id,beneficiary_id,kind),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
ALTER TABLE enterprise_workbooks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON enterprise_workbooks TO edp_tenant USING (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON enterprise_workbooks TO edp_tenant;
