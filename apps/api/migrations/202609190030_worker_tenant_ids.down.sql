BEGIN;

DROP FUNCTION IF EXISTS worker_tenant_ids();

DELETE FROM schema_migrations WHERE version = '202609190030';

COMMIT;
