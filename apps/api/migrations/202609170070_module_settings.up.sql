BEGIN;

CREATE TABLE module_settings (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  module_id VARCHAR(128) NOT NULL,
  values JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(values) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT module_settings_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, module_id)
);

ALTER TABLE module_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE module_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON module_settings
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON module_settings TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609170070');

COMMIT;
