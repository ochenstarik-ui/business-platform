BEGIN;

ALTER TABLE sessions
  ADD COLUMN denied_permissions TEXT[] NOT NULL DEFAULT '{}';

CREATE TABLE audit_log (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL,
  actor_user_id VARCHAR(26) NOT NULL,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(100) NOT NULL,
  target_id VARCHAR(26) NOT NULL,
  request_id VARCHAR(64) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT audit_log_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT audit_log_target_id_ulid CHECK (target_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  FOREIGN KEY (tenant_id, actor_user_id) REFERENCES users(tenant_id, id)
);

CREATE INDEX audit_log_tenant_occurred_idx
  ON audit_log (tenant_id, occurred_at DESC, id DESC);
CREATE INDEX audit_log_tenant_target_idx
  ON audit_log (tenant_id, target_type, target_id);

ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT ON audit_log TO krona_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609050003');
COMMIT;
