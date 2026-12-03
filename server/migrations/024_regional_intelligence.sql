CREATE TABLE enterprise_regions (
 organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL, province text NOT NULL CHECK(province IN ('Eastern Cape','Free State','Gauteng','KwaZulu-Natal','Limpopo','Mpumalanga','Northern Cape','North West','Western Cape','Other')),
 PRIMARY KEY(organisation_id,enrolment_id),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
ALTER TABLE enterprise_regions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON enterprise_regions TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON enterprise_regions TO edp_tenant;
