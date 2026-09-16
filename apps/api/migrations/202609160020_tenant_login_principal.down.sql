BEGIN;

REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT) FROM krona_app;
DROP FUNCTION IF EXISTS find_tenant_login_principal(TEXT, TEXT);

DELETE FROM schema_migrations WHERE version = '202609160020';
COMMIT;
