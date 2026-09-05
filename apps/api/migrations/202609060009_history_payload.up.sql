BEGIN;

ALTER TABLE audit_log
  ADD COLUMN payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD CONSTRAINT audit_log_payload_object CHECK (jsonb_typeof(payload) = 'object');

INSERT INTO schema_migrations (version) VALUES ('202609060009');
COMMIT;
