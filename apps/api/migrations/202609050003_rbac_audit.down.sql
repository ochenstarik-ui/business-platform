BEGIN;
DROP TABLE IF EXISTS audit_log;
ALTER TABLE sessions DROP COLUMN IF EXISTS denied_permissions;
DELETE FROM schema_migrations WHERE version = '202609050003';
COMMIT;
