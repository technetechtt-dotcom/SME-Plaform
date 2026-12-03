-- Explicitly opted-in institutional directory; no membership or business records exposed.
CREATE TABLE ecosystem_directory (
 organisation_id uuid PRIMARY KEY REFERENCES organisations(id),
 display_name text NOT NULL CHECK(length(trim(display_name)) BETWEEN 2 AND 200),
 services text NOT NULL CHECK(length(services) BETWEEN 1 AND 4000),
 published boolean NOT NULL DEFAULT false
);
CREATE TABLE ecosystem_opportunities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 200),
 requirements text NOT NULL CHECK(length(requirements) BETWEEN 1 AND 10000),
 deadline date NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ecosystem_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_org uuid NOT NULL REFERENCES organisations(id), target_org uuid NOT NULL REFERENCES organisations(id),
 beneficiary_id uuid NOT NULL, opportunity_id uuid REFERENCES ecosystem_opportunities(id),
 kind text NOT NULL CHECK(kind IN ('referral','supplier')),
 summary text NOT NULL CHECK(length(trim(summary)) BETWEEN 1 AND 4000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','withdrawn','completed')),
 decision_note text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(source_org,beneficiary_id) REFERENCES memberships(organisation_id,user_id),
 CHECK(source_org<>target_org), CHECK((kind='supplier')=(opportunity_id IS NOT NULL))
);
CREATE INDEX ecosystem_requests_source ON ecosystem_requests(source_org,beneficiary_id);
CREATE INDEX ecosystem_requests_target ON ecosystem_requests(target_org,status);
CREATE UNIQUE INDEX ecosystem_supplier_once ON ecosystem_requests(source_org,beneficiary_id,opportunity_id) WHERE opportunity_id IS NOT NULL;
ALTER TABLE ecosystem_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecosystem_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE ecosystem_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY directory_read ON ecosystem_directory FOR SELECT TO edp_tenant USING(published OR organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY directory_insert ON ecosystem_directory FOR INSERT TO edp_tenant WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY directory_update ON ecosystem_directory FOR UPDATE TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY opportunities_read ON ecosystem_opportunities FOR SELECT TO edp_tenant USING(status='published' OR organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY opportunities_insert ON ecosystem_opportunities FOR INSERT TO edp_tenant WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY opportunities_update ON ecosystem_opportunities FOR UPDATE TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY requests_read ON ecosystem_requests FOR SELECT TO edp_tenant USING(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY requests_insert ON ecosystem_requests FOR INSERT TO edp_tenant WITH CHECK(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid AND beneficiary_id=nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY requests_update ON ecosystem_requests FOR UPDATE TO edp_tenant USING(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON ecosystem_directory,ecosystem_opportunities TO edp_tenant;
GRANT SELECT,INSERT ON ecosystem_requests TO edp_tenant;
GRANT UPDATE(status,decision_note,updated_at) ON ecosystem_requests TO edp_tenant;
