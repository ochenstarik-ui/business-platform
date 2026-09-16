BEGIN;

CREATE TABLE invites (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  email VARCHAR(320) NOT NULL,
  email_lower VARCHAR(320) NOT NULL,
  role_id VARCHAR(26) NOT NULL,
  invited_by VARCHAR(26) NOT NULL,
  state VARCHAR(16) NOT NULL CHECK (state IN ('pending', 'accepted', 'revoked', 'expired')),
  token_hash VARCHAR(255) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  accepted_at TIMESTAMPTZ NULL,
  CONSTRAINT invites_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id),
  FOREIGN KEY (tenant_id, invited_by) REFERENCES users (tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX invites_pending_email_idx
  ON invites (tenant_id, email_lower)
  WHERE state = 'pending';

CREATE INDEX invites_token_hash_idx
  ON invites (token_hash);

ALTER TABLE invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE invites FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON invites
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON invites TO krona_app;

CREATE TABLE ownership_transfers (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  from_user_id VARCHAR(26) NOT NULL,
  to_user_id VARCHAR(26) NOT NULL,
  state VARCHAR(16) NOT NULL CHECK (state IN ('pending', 'confirmed', 'cancelled', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TIMESTAMPTZ NULL,
  CONSTRAINT ownership_transfers_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CHECK (from_user_id <> to_user_id),
  FOREIGN KEY (tenant_id, from_user_id) REFERENCES users (tenant_id, id),
  FOREIGN KEY (tenant_id, to_user_id) REFERENCES users (tenant_id, id),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX ownership_transfers_pending_idx
  ON ownership_transfers (tenant_id)
  WHERE state = 'pending';

ALTER TABLE ownership_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE ownership_transfers FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON ownership_transfers
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON ownership_transfers TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609170020');
COMMIT;
