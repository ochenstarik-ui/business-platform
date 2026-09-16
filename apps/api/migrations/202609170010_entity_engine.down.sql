BEGIN;

DROP TABLE IF EXISTS entity_records;
DROP TABLE IF EXISTS field_definitions;
DROP TABLE IF EXISTS entity_types;

DELETE FROM schema_migrations WHERE version = '202609170010';

COMMIT;
