BEGIN;

DROP TABLE IF EXISTS user_mfa;

DELETE FROM schema_migrations WHERE version = '202609160030';
COMMIT;
