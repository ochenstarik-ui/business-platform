BEGIN;
DROP INDEX companies_tenant_created_active_idx;
DROP TABLE orders;
DROP TABLE warehouses;
ALTER TABLE tenants
  DROP CONSTRAINT tenants_timezone_not_empty,
  DROP CONSTRAINT tenants_base_currency_iso4217,
  DROP COLUMN timezone,
  DROP COLUMN base_currency_code;
DELETE FROM schema_migrations WHERE version = '202609060007';
COMMIT;
