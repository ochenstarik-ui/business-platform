BEGIN;

DROP TABLE IF EXISTS installed_modules;

DELETE FROM schema_migrations WHERE version = '202609180010';

COMMIT;
