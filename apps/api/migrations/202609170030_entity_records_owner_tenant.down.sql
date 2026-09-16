BEGIN;

DELETE FROM schema_migrations WHERE version = '202609170030';
COMMIT;
