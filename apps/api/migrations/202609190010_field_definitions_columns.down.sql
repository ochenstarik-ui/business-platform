BEGIN;

ALTER TABLE field_definitions DROP COLUMN IF EXISTS label;
ALTER TABLE field_definitions DROP COLUMN IF EXISTS created_at;
ALTER TABLE field_definitions DROP COLUMN IF EXISTS updated_at;

DELETE FROM schema_migrations WHERE version = '202609190010';

COMMIT;
