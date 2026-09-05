BEGIN;
DELETE FROM schema_migrations WHERE version = '202609060009';
ALTER TABLE audit_log DROP COLUMN payload;
COMMIT;
