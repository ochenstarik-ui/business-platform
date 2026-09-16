BEGIN;

CREATE TABLE entity_types (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  slug VARCHAR(63) NOT NULL CHECK (slug ~ '^[a-z][a-z0-9_]{0,62}$'),
  name VARCHAR(255) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id)
);

ALTER TABLE entity_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE entity_types FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON entity_types
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON entity_types TO krona_app;

CREATE TABLE field_definitions (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL,
  entity_type_id VARCHAR(26) NOT NULL,
  key VARCHAR(63) NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,62}$'),
  field_type VARCHAR(16) NOT NULL CHECK (field_type IN ('text', 'integer', 'boolean', 'date', 'datetime', 'money', 'json')),
  is_required BOOLEAN NOT NULL DEFAULT false,
  validation_rules JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(validation_rules) = 'object'),
  FOREIGN KEY (tenant_id, entity_type_id) REFERENCES entity_types (tenant_id, id),
  UNIQUE (tenant_id, entity_type_id, key),
  CHECK (key NOT IN ('id', 'tenant_id', 'created_at', 'updated_at', 'deleted_at', 'version'))
);

ALTER TABLE field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_definitions FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON field_definitions
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON field_definitions TO krona_app;

CREATE TABLE entity_records (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL,
  entity_type_id VARCHAR(26) NOT NULL,
  fields JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(fields) = 'object'),
  owner_id VARCHAR(26) NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ NULL,
  FOREIGN KEY (tenant_id, entity_type_id) REFERENCES entity_types (tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE INDEX entity_records_tenant_type_id_idx ON entity_records (tenant_id, entity_type_id, id);
CREATE INDEX entity_records_fields_gin_idx ON entity_records USING gin (fields);

ALTER TABLE entity_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE entity_records FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON entity_records
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON entity_records TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609170010');

COMMIT;
