CREATE TABLE enterprise_funding_opportunities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 title text NOT NULL, sector text NOT NULL, requirements text NOT NULL, source_url text NOT NULL,
 deadline date NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','closed')),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE enterprise_funding_opportunities ENABLE ROW LEVEL SECURITY;
CREATE POLICY funding_read ON enterprise_funding_opportunities FOR SELECT TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY funding_insert ON enterprise_funding_opportunities FOR INSERT TO edp_tenant WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
CREATE POLICY funding_update ON enterprise_funding_opportunities FOR UPDATE TO edp_tenant USING(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK(organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON enterprise_funding_opportunities TO edp_tenant;
