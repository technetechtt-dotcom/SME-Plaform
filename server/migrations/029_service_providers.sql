ALTER TABLE organisations ADD COLUMN institution_type text NOT NULL DEFAULT 'enterprise_development' CHECK(institution_type IN ('government','municipality','venture_capital','funder','corporate','enterprise_development','incubator','university','ngo','other'));
CREATE TABLE provider_profiles (
 organisation_id uuid NOT NULL, user_id uuid NOT NULL, provider_type text NOT NULL CHECK(provider_type IN ('individual','company')), display_name text NOT NULL, qualifications text NOT NULL, expertise text NOT NULL,
 verification text NOT NULL DEFAULT 'pending' CHECK(verification IN ('pending','verified','returned')), verification_note text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 1,
 PRIMARY KEY(organisation_id,user_id), FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE TABLE provider_appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, provider_id uuid NOT NULL,
 scope text NOT NULL, deliverables text NOT NULL, starts_on date NOT NULL, ends_on date NOT NULL, fee_cents bigint NOT NULL CHECK(fee_cents>=0),
 status text NOT NULL DEFAULT 'offered' CHECK(status IN ('offered','accepted','declined','closed')), created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(ends_on>=starts_on), UNIQUE(id,organisation_id),
 FOREIGN KEY(programme_id,organisation_id) REFERENCES programmes(id,organisation_id), FOREIGN KEY(organisation_id,provider_id) REFERENCES provider_profiles(organisation_id,user_id)
);
CREATE UNIQUE INDEX provider_active_appointment ON provider_appointments(organisation_id,programme_id,provider_id) WHERE status IN ('offered','accepted');
CREATE TABLE provider_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, appointment_id uuid NOT NULL, invoice_reference text NOT NULL, evidence text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>0),
 status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','approved','returned','paid')), review_note text NOT NULL DEFAULT '', reviewer_id uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(appointment_id,invoice_reference), FOREIGN KEY(appointment_id,organisation_id) REFERENCES provider_appointments(id,organisation_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['provider_profiles','provider_appointments','provider_claims'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO edp_tenant',t);
 END LOOP;
END $$;
