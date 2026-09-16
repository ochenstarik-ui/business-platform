BEGIN;

-- Поверхность миграции FND-API-54: таблицы Entity Engine
-- Таблицы:
--   1. entity_types (id, tenant_id, slug, name, is_system, created_at, updated_at)
--   2. field_definitions (id, tenant_id, entity_type_id, key, field_type, is_required, validation_rules)
--   3. entity_records (id, tenant_id, entity_type_id, fields, owner_id, created_at, updated_at, deleted_at)

DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

INSERT INTO schema_migrations (version) VALUES ('202609170010');
COMMIT;
