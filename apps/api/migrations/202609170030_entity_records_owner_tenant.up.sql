BEGIN;

-- Поверхность миграции FND-API-54 замечание: составная связь owner_id с арендатором
DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

INSERT INTO schema_migrations (version) VALUES ('202609170030');
COMMIT;
