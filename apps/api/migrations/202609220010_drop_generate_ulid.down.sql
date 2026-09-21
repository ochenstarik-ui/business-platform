BEGIN;

-- Поверхность отката миграции FND-API-85: восстановить функцию generate_ulid()

DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

DELETE FROM schema_migrations WHERE version = '202609220010';
COMMIT;
