-- Restrict business records to the beneficiary principal even inside a tenant.
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['business_customers','business_stock','business_transactions'] LOOP
 EXECUTE format('DROP POLICY tenant_scope ON %I',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid AND owner_id=nullif(current_setting(''app.user_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid AND owner_id=nullif(current_setting(''app.user_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
