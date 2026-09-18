BEGIN;

CREATE TABLE installed_modules (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  module_id VARCHAR(128) NOT NULL,
  installed_version VARCHAR(64) NOT NULL DEFAULT '',
  service_url VARCHAR(512) NOT NULL,
  api_prefix VARCHAR(255) NULL,
  state VARCHAR(32) NOT NULL DEFAULT 'installed' CHECK (state IN ('installed', 'enabled', 'disabled')),
  manifest JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(manifest) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT installed_modules_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, module_id)
);

ALTER TABLE installed_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE installed_modules FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON installed_modules
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON installed_modules TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609180010');

COMMIT;
