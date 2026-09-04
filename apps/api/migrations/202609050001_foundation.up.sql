BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(20) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

SELECT format(
  'CREATE ROLE krona_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD %L',
  :'app_password'
)
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'krona_app') \gexec
SELECT format('ALTER ROLE krona_app PASSWORD %L', :'app_password') \gexec

CREATE TABLE tenants (
  id VARCHAR(26) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  default_locale VARCHAR(35) NOT NULL DEFAULT 'en-US',
  configuration_version BIGINT NOT NULL DEFAULT 1 CHECK (configuration_version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tenants_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$')
);

CREATE TABLE users (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  email VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT users_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX users_tenant_email_active_idx ON users (tenant_id, lower(email)) WHERE deleted_at IS NULL;

CREATE TABLE roles (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  name VARCHAR(100) NOT NULL,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT roles_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE user_roles (
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  user_id VARCHAR(26) NOT NULL,
  role_id VARCHAR(26) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_id, role_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles(tenant_id, id)
);

CREATE FUNCTION current_tenant_id() RETURNS VARCHAR(26)
LANGUAGE sql STABLE PARALLEL SAFE
RETURN NULLIF(current_setting('app.tenant_id', true), '');

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenants
  USING (id = current_tenant_id()) WITH CHECK (id = current_tenant_id());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON users
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON roles
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_roles
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());

REVOKE CONNECT ON DATABASE :DBNAME FROM PUBLIC;
SELECT format('GRANT CONNECT ON DATABASE %I TO krona_app', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO krona_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON tenants, users, roles, user_roles TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609050001');
COMMIT;
