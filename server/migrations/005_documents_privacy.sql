CREATE TABLE IF NOT EXISTS private_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL,
 owner_id uuid NOT NULL, filename text NOT NULL, mime_type text NOT NULL CHECK(mime_type IN ('application/pdf','image/png','image/jpeg')),
 size_bytes integer NOT NULL CHECK(size_bytes BETWEEN 1 AND 524288),
 ciphertext bytea NOT NULL, iv bytea NOT NULL, auth_tag bytea NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organisation_id,owner_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE INDEX IF NOT EXISTS private_documents_owner_idx ON private_documents(organisation_id,owner_id,created_at DESC);
CREATE TABLE IF NOT EXISTS privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK(kind IN ('erasure','access','correction')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','review','completed','refused')),
 created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz, decision_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS privacy_request_open_idx ON privacy_requests(user_id,kind) WHERE status IN ('pending','review');
