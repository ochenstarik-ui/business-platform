BEGIN;

ALTER TABLE entity_records
  DROP CONSTRAINT IF EXISTS entity_records_owner_tenant_fk;

ALTER TABLE entity_records
  ADD FOREIGN KEY (owner_id) REFERENCES users(id);

DELETE FROM schema_migrations WHERE version = '202609170030';

COMMIT;
