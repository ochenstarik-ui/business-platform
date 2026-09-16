BEGIN;

DROP TABLE IF EXISTS ownership_transfers;
DROP TABLE IF EXISTS invites;

DELETE FROM schema_migrations WHERE version = '202609170020';
COMMIT;
