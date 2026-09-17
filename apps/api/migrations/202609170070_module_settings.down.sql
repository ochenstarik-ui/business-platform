BEGIN;

DROP TABLE IF EXISTS module_settings;

DELETE FROM schema_migrations WHERE version = '202609170070';

COMMIT;
