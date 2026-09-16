BEGIN;

-- Поверхность миграции FND-API-55: таблицы приглашений и передачи владения организацией
-- Таблицы:
--   1. invites (id, tenant_id, email, email_lower, role_id, invited_by, state, token_hash, expires_at, created_at, accepted_at)
--   2. ownership_transfers (id, tenant_id, from_user_id, to_user_id, state, expires_at, created_at, resolved_at)

DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

INSERT INTO schema_migrations (version) VALUES ('202609170020');
COMMIT;
