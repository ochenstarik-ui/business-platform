BEGIN;

CREATE TABLE contacts (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  company_id VARCHAR(26),
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(32),
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT contacts_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT contacts_company_id_ulid CHECK (
    company_id IS NULL OR company_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  ),
  CONSTRAINT contacts_custom_fields_object CHECK (jsonb_typeof(custom_fields) = 'object'),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX contacts_tenant_email_active_idx
  ON contacts (tenant_id, lower(email))
  WHERE deleted_at IS NULL AND email IS NOT NULL;
CREATE UNIQUE INDEX contacts_tenant_phone_active_idx
  ON contacts (tenant_id, phone)
  WHERE deleted_at IS NULL AND phone IS NOT NULL;
CREATE INDEX contacts_tenant_name_active_idx
  ON contacts (tenant_id, last_name, first_name, id)
  WHERE deleted_at IS NULL;
CREATE INDEX contacts_tenant_created_active_idx
  ON contacts (tenant_id, created_at, id)
  WHERE deleted_at IS NULL;

ALTER TABLE contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE contacts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON contacts
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON contacts TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609050005');
COMMIT;
