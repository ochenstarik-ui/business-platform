BEGIN;

ALTER TABLE auth_login_attempts
  DROP CONSTRAINT IF EXISTS auth_login_attempts_scope_check;

ALTER TABLE auth_login_attempts
  ADD CHECK (scope IN ('account', 'source'));

ALTER TABLE tenants
  DROP COLUMN IF EXISTS mfa_required_since,
  DROP COLUMN IF EXISTS mfa_required;

REVOKE ALL ON FUNCTION resolve_tenant_by_domain(TEXT) FROM krona_app;
DROP FUNCTION IF EXISTS resolve_tenant_by_domain(TEXT);

DROP TABLE IF EXISTS tenant_domains;

DELETE FROM schema_migrations WHERE version = '202609160010';
COMMIT;
