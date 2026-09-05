BEGIN;
DROP TABLE contacts;
DELETE FROM schema_migrations WHERE version = '202609050005';
COMMIT;
