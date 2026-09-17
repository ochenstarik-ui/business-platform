BEGIN;

ALTER TABLE invites
  DROP COLUMN IF EXISTS revoked_at;

DELETE FROM schema_migrations WHERE version = '202609170040';
COMMIT;
