CREATE TABLE user_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, user_id uuid NOT NULL,
 dedupe_key text NOT NULL, title text NOT NULL, detail text NOT NULL, destination text NOT NULL CHECK(destination IN ('tasks','mentoring','collaboration','programme-centre')),
 created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 UNIQUE(organisation_id,user_id,dedupe_key), FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id)
);
ALTER TABLE user_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_notifications ON user_notifications TO edp_tenant USING (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid AND user_id=nullif(current_setting('app.user_id',true),'')::uuid) WITH CHECK (organisation_id=nullif(current_setting('edp.tenant_id',true),'')::uuid AND user_id=nullif(current_setting('app.user_id',true),'')::uuid);
GRANT SELECT,INSERT ON user_notifications TO edp_tenant;
GRANT UPDATE(read_at) ON user_notifications TO edp_tenant;
CREATE INDEX notifications_inbox ON user_notifications(organisation_id,user_id,created_at DESC);
