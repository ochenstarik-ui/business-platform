BEGIN;

DROP FUNCTION IF EXISTS generate_ulid();

INSERT INTO schema_migrations (version) VALUES ('202609220010');

COMMIT;
