ALTER TABLE memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check CHECK(role IN ('owner','admin','mentor','beneficiary','viewer','investor','government'));
ALTER TABLE invitations DROP CONSTRAINT invitations_role_check;
ALTER TABLE invitations ADD CONSTRAINT invitations_role_check CHECK(role IN ('admin','mentor','beneficiary','viewer','investor','government'));
CREATE TABLE investment_profiles(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organisation_id uuid NOT NULL,enrolment_id uuid NOT NULL,
 summary text NOT NULL,sector text NOT NULL,funding_cents bigint NOT NULL CHECK(funding_cents>0),
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','withdrawn')),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(enrolment_id),UNIQUE(id,organisation_id),FOREIGN KEY(enrolment_id,organisation_id) REFERENCES enrolments(id,organisation_id)
);
CREATE TABLE investment_interests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organisation_id uuid NOT NULL,profile_id uuid NOT NULL,investor_id uuid NOT NULL,
 message text NOT NULL,status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','accepted','declined','withdrawn')),
 created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(profile_id,investor_id),
 FOREIGN KEY(profile_id,organisation_id) REFERENCES investment_profiles(id,organisation_id),
 FOREIGN KEY(organisation_id,investor_id) REFERENCES memberships(organisation_id,user_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['investment_profiles','investment_interests'] LOOP
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO edp_tenant',t);
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 END LOOP;
END $$;
