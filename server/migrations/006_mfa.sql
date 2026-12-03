ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_secret bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pending bytea;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_pending_until timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_last_step bigint NOT NULL DEFAULT -1;
CREATE TABLE IF NOT EXISTS mfa_recovery_codes(user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, code_hash text NOT NULL, PRIMARY KEY(user_id,code_hash));
