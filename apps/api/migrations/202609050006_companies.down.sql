BEGIN;
ALTER TABLE contacts DROP CONSTRAINT contacts_tenant_company_fk;
DROP TABLE companies;
DELETE FROM schema_migrations WHERE version = '202609050006';
COMMIT;
