BEGIN;

CREATE TABLE companies (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  name VARCHAR(255) NOT NULL,
  tax_number VARCHAR(32),
  custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT companies_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT companies_custom_fields_object CHECK (jsonb_typeof(custom_fields) = 'object'),
  UNIQUE (tenant_id, id)
);

CREATE INDEX companies_tenant_name_active_idx
  ON companies (tenant_id, name, id)
  WHERE deleted_at IS NULL;
CREATE INDEX companies_tenant_tax_number_active_idx
  ON companies (tenant_id, tax_number, id)
  WHERE deleted_at IS NULL AND tax_number IS NOT NULL;

ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companies
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON companies TO krona_app;

ALTER TABLE contacts
  ADD CONSTRAINT contacts_tenant_company_fk
  FOREIGN KEY (tenant_id, company_id)
  REFERENCES companies (tenant_id, id)
  ON DELETE RESTRICT;

INSERT INTO schema_migrations (version) VALUES ('202609050006');
COMMIT;
