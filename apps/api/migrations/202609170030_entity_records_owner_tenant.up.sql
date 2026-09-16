BEGIN;

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.entity_records'::regclass
    AND contype = 'f'
    AND conname != 'entity_records_owner_tenant_fk'
    AND pg_get_constraintdef(oid) LIKE '%owner_id%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE entity_records DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE entity_records
  ADD CONSTRAINT entity_records_owner_tenant_fk
  FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id);

INSERT INTO schema_migrations (version) VALUES ('202609170030');

COMMIT;
