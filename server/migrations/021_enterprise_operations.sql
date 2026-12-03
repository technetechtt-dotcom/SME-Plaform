CREATE TABLE esd_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, programme_id uuid NOT NULL, beneficiary_id uuid NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','qualified','rejected')),
 qualification_note text NOT NULL DEFAULT '', verified_by uuid REFERENCES users(id), verified_at timestamptz,
 UNIQUE(organisation_id,programme_id,beneficiary_id), UNIQUE(id,organisation_id),
 FOREIGN KEY(organisation_id,programme_id,beneficiary_id) REFERENCES enrolments(organisation_id,programme_id,beneficiary_id)
);
CREATE TABLE esd_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, case_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('intervention','evaluation','contract','performance','bbbee_evidence')),
 title text NOT NULL, details text NOT NULL, due_on date, amount_cents bigint CHECK(amount_cents>=0),
 document_id uuid REFERENCES private_documents(id), status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','completed','rejected')),
 created_by uuid NOT NULL REFERENCES users(id), reviewed_by uuid REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(case_id,organisation_id) REFERENCES esd_cases(id,organisation_id),
 CHECK(kind<>'bbbee_evidence' OR document_id IS NOT NULL)
);
CREATE TABLE business_customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, owner_id uuid NOT NULL, name text NOT NULL, email text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
 UNIQUE(id,organisation_id,owner_id), FOREIGN KEY(organisation_id,owner_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE TABLE business_stock (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, owner_id uuid NOT NULL, sku text NOT NULL, name text NOT NULL, quantity integer NOT NULL DEFAULT 0 CHECK(quantity>=0), price_cents bigint NOT NULL CHECK(price_cents>=0),
 UNIQUE(organisation_id,owner_id,sku), UNIQUE(id,organisation_id,owner_id), FOREIGN KEY(organisation_id,owner_id) REFERENCES memberships(organisation_id,user_id)
);
CREATE TABLE business_transactions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, owner_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('quote','invoice','expense','sale','stock_receipt')),
 customer_id uuid, stock_id uuid, description text NOT NULL, quantity integer NOT NULL CHECK(quantity>0), unit_cents bigint NOT NULL CHECK(unit_cents>=0),
 total_cents bigint GENERATED ALWAYS AS (quantity::bigint*unit_cents) STORED, status text NOT NULL CHECK(status IN ('draft','issued','paid','recorded','void')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organisation_id,owner_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(customer_id,organisation_id,owner_id) REFERENCES business_customers(id,organisation_id,owner_id),
 FOREIGN KEY(stock_id,organisation_id,owner_id) REFERENCES business_stock(id,organisation_id,owner_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['esd_cases','esd_records','business_customers','business_stock','business_transactions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO edp_tenant USING (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid) WITH CHECK (organisation_id=nullif(current_setting(''edp.tenant_id'',true),'''')::uuid)',t);
 EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO edp_tenant',t);
 END LOOP;
END $$;
