-- Consolidation of the production-platform expansion (004) with the
-- enrolment/evidence stack (005-011): malware-scanning columns on the
-- encrypted document store, a full privacy-administration schema, and
-- grants so every database role can reach the tables it is entitled to.

-- Malware scanning & quarantine metadata for private_documents (005).
-- The application-level allowlist (documents.js) now governs types and the
-- 10 MB limit, so the narrower 005-era database checks are retired.
ALTER TABLE private_documents DROP CONSTRAINT IF EXISTS private_documents_mime_type_check;
ALTER TABLE private_documents DROP CONSTRAINT IF EXISTS private_documents_size_bytes_check;
ALTER TABLE private_documents
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS programme_id uuid REFERENCES programmes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS scan_status text NOT NULL DEFAULT 'quarantined'
    CHECK (scan_status IN ('quarantined','clean','infected','rejected','deleted')),
  ADD COLUMN IF NOT EXISTS scanner text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS scan_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS scanned_at timestamptz,
  ADD COLUMN IF NOT EXISTS released_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS released_at timestamptz;
CREATE INDEX IF NOT EXISTS private_documents_scan_idx
  ON private_documents(organisation_id, scan_status, created_at DESC);

-- Privacy administration on privacy_requests (005): tracking, assignment,
-- statutory due dates and completion evidence, plus the full POPIA
-- request vocabulary used by the privacy module.
ALTER TABLE privacy_requests
  ADD COLUMN IF NOT EXISTS organisation_id uuid REFERENCES organisations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS details text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS due_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS completion_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE privacy_requests DROP CONSTRAINT IF EXISTS privacy_requests_kind_check;
ALTER TABLE privacy_requests ADD CONSTRAINT privacy_requests_kind_check
  CHECK (kind IN ('access','export','erasure','correction','objection','restriction'));
ALTER TABLE privacy_requests DROP CONSTRAINT IF EXISTS privacy_requests_status_check;
ALTER TABLE privacy_requests ADD CONSTRAINT privacy_requests_status_check
  CHECK (status IN ('pending','review','approved','refused','completed','cancelled'));
CREATE INDEX IF NOT EXISTS privacy_requests_queue_idx ON privacy_requests(status, due_at);

-- Grants for the consolidated tables, per role.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='edp_tenant') THEN
    EXECUTE 'GRANT SELECT,INSERT,UPDATE ON investor_workspaces,investor_workspace_access,due_diligence_items,growth_passports,passport_shares,organisation_subscriptions,invoices,invoice_items,payment_events,support_tickets,support_messages,onboarding_tasks TO edp_tenant';
    EXECUTE 'GRANT SELECT ON subscription_plans TO edp_tenant';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_runtime') THEN
    EXECUTE 'GRANT SELECT,INSERT,UPDATE ON private_documents,privacy_requests TO sme_runtime';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_platform_operator') THEN
    EXECUTE 'GRANT SELECT,INSERT,UPDATE ON privacy_requests TO sme_platform_operator';
    EXECUTE 'GRANT SELECT,UPDATE ON private_documents TO sme_platform_operator';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='sme_readonly') THEN
    EXECUTE 'REVOKE SELECT ON private_documents FROM sme_readonly';
    EXECUTE 'GRANT SELECT (id,organisation_id,owner_id,programme_id,category,filename,mime_type,size_bytes,content_sha256,scan_status,scanner,scan_details,scanned_at,created_at) ON private_documents TO sme_readonly';
  END IF;
END $$;
