BEGIN;

DROP TABLE consumed_refresh_tokens;
REVOKE ALL ON FUNCTION find_login_principals(TEXT) FROM krona_app;
DROP FUNCTION find_login_principals(TEXT);
DROP TABLE auth_login_attempts;
ALTER TABLE users DROP COLUMN password_hash;

DELETE FROM schema_migrations WHERE version = '202609050004';
COMMIT;
