CREATE TABLE ecosystem_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 kind text NOT NULL CHECK(kind IN ('professional','equipment','facility','partnership')),
 title text NOT NULL, description text NOT NULL, country text NOT NULL, region text NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ecosystem_asset_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), asset_id uuid NOT NULL REFERENCES ecosystem_assets(id),
 source_org uuid NOT NULL, target_org uuid NOT NULL REFERENCES organisations(id), beneficiary_id uuid NOT NULL,
 summary text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','withdrawn','completed')),
 outcome text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(source_org,beneficiary_id) REFERENCES memberships(organisation_id,user_id),
 CHECK(source_org<>target_org)
);
CREATE UNIQUE INDEX asset_request_once ON ecosystem_asset_requests(asset_id,source_org,beneficiary_id);
CREATE TABLE innovation_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, enrolment_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('research','ip','export')),
 title text NOT NULL, description text NOT NULL, stage text NOT NULL, next_action text NOT NULL, due_on date,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
ALTER TABLE ecosystem_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY asset_read ON ecosystem_assets FOR SELECT TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid OR status='published');
CREATE POLICY asset_insert ON ecosystem_assets FOR INSERT TO edp_tenant WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY asset_update ON ecosystem_assets FOR UPDATE TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
ALTER TABLE ecosystem_asset_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY asset_request_read ON ecosystem_asset_requests FOR SELECT TO edp_tenant USING(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY asset_request_insert ON ecosystem_asset_requests FOR INSERT TO edp_tenant WITH CHECK(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid AND beneficiary_id=nullif(current_setting('app.user_id',true),'')::uuid);
CREATE POLICY asset_request_update ON ecosystem_asset_requests FOR UPDATE TO edp_tenant USING(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(source_org=nullif(current_setting('edp.tenant_id',true),'')::uuid OR target_org=nullif(current_setting('edp.tenant_id',true),'')::uuid);
ALTER TABLE innovation_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON innovation_records TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON ecosystem_assets,innovation_records TO edp_tenant;
GRANT SELECT,INSERT ON ecosystem_asset_requests TO edp_tenant;
GRANT UPDATE(status,outcome) ON ecosystem_asset_requests TO edp_tenant;
