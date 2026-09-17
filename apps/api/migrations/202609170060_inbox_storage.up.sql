BEGIN;

CREATE TABLE inbox (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  consumer VARCHAR(128) NOT NULL,
  idempotency_key VARCHAR(255) NOT NULL,
  event_type VARCHAR(128) NULL,
  content_fingerprint VARCHAR(255) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT inbox_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, consumer, idempotency_key)
);

CREATE INDEX inbox_lookup_idx
  ON inbox (tenant_id, idempotency_key);

ALTER TABLE inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE inbox FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON inbox
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON inbox TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609170060');

COMMIT;
