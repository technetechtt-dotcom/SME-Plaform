ALTER TABLE private_documents ADD COLUMN IF NOT EXISTS content_sha256 text CHECK(content_sha256 IS NULL OR content_sha256 ~ '^[0-9a-f]{64}$');
CREATE INDEX IF NOT EXISTS document_fingerprint_idx ON private_documents(organisation_id,content_sha256) WHERE content_sha256 IS NOT NULL;
ALTER TABLE milestone_signoffs ADD COLUMN IF NOT EXISTS approver_conflict_declaration text;
ALTER TABLE milestone_signoffs ADD COLUMN IF NOT EXISTS duplicate_review_note text;
