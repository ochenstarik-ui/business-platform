BEGIN;

-- Поверхность миграции FND-API-85: снять брошенный SQL-генератор ULID

DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

INSERT INTO schema_migrations (version) VALUES ('202609220010');
COMMIT;
