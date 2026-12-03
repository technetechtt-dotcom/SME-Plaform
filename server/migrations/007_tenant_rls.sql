-- Runtime tenant requests switch to a restricted role inside a transaction.
-- Migration identity must have CREATEROLE and be allowed to grant role membership.
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='edp_tenant') THEN
   CREATE ROLE edp_tenant NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='edp_tenant' AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolcreaterole OR rolcreatedb)) THEN
   RAISE EXCEPTION 'edp_tenant role must be restricted';
 END IF;
 EXECUTE format('GRANT edp_tenant TO %I',current_user);
END $$;
GRANT USAGE ON SCHEMA public TO edp_tenant;
GRANT SELECT(id,email,disabled_at,verified_at,created_at) ON users TO edp_tenant;
GRANT SELECT,UPDATE ON organisations TO edp_tenant;
GRANT SELECT,INSERT,UPDATE ON memberships,invitations,programmes,applications,enrolments,development_milestones,tasks,mentor_sessions,monthly_returns,milestone_signoffs,private_documents TO edp_tenant;
GRANT SELECT,INSERT ON ledger_entries,audit_events TO edp_tenant;
GRANT USAGE ON SEQUENCE audit_events_id_seq TO edp_tenant;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['memberships','invitations','programmes','applications','enrolments','development_milestones','tasks','mentor_sessions','monthly_returns','milestone_signoffs','private_documents','ledger_entries','audit_events'] LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id = nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id = nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON organisations TO edp_tenant USING (id = nullif(current_setting('edp.tenant_id',true),'')::uuid) WITH CHECK (id = nullif(current_setting('edp.tenant_id',true),'')::uuid);
