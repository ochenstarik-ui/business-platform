BEGIN;

ALTER TABLE users
  ADD COLUMN password_hash TEXT;

CREATE TABLE auth_login_attempts (
  scope VARCHAR(16) NOT NULL CHECK (scope IN ('account', 'source')),
  subject_hash CHAR(64) NOT NULL,
  failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
  blocked_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  last_failure_at TIMESTAMPTZ,
  PRIMARY KEY (scope, subject_hash),
  CONSTRAINT auth_login_attempts_hash CHECK (subject_hash ~ '^[0-9a-f]{64}$')
);

CREATE FUNCTION find_login_principals(candidate_email TEXT)
RETURNS TABLE (
  user_id VARCHAR(26),
  tenant_id VARCHAR(26),
  email VARCHAR(255),
  password_hash TEXT,
  locale VARCHAR(35),
  roles TEXT[],
  permissions TEXT[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $function$
  SELECT
    users.id,
    users.tenant_id,
    users.email,
    users.password_hash,
    tenants.default_locale,
    COALESCE(
      (
        SELECT array_agg(roles.name ORDER BY roles.name)
        FROM public.user_roles
        JOIN public.roles
          ON roles.tenant_id = user_roles.tenant_id
         AND roles.id = user_roles.role_id
        WHERE user_roles.tenant_id = users.tenant_id
          AND user_roles.user_id = users.id
      ),
      ARRAY[]::TEXT[]
    ),
    COALESCE(
      (
        SELECT array_agg(DISTINCT role_permission.value ORDER BY role_permission.value)
        FROM public.user_roles
        JOIN public.roles
          ON roles.tenant_id = user_roles.tenant_id
         AND roles.id = user_roles.role_id
        CROSS JOIN LATERAL unnest(roles.permissions) AS role_permission(value)
        WHERE user_roles.tenant_id = users.tenant_id
          AND user_roles.user_id = users.id
      ),
      ARRAY[]::TEXT[]
    )
  FROM public.users
  JOIN public.tenants ON tenants.id = users.tenant_id
  WHERE users.deleted_at IS NULL
    AND lower(users.email) = lower(candidate_email)
  ORDER BY users.tenant_id, users.id
  LIMIT 16;
$function$;

REVOKE ALL ON FUNCTION find_login_principals(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_login_principals(TEXT) TO krona_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_login_attempts TO krona_app;

CREATE TABLE consumed_refresh_tokens (
  refresh_token_hash CHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL,
  user_id VARCHAR(26) NOT NULL,
  session_id VARCHAR(26) NOT NULL REFERENCES sessions(id),
  consumed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users(tenant_id, id),
  CONSTRAINT consumed_refresh_tokens_session_ulid
    CHECK (session_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT consumed_refresh_tokens_hash
    CHECK (refresh_token_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX consumed_refresh_tokens_session_idx
  ON consumed_refresh_tokens (tenant_id, session_id, consumed_at DESC);

ALTER TABLE consumed_refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE consumed_refresh_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON consumed_refresh_tokens
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT ON consumed_refresh_tokens TO krona_app;
REVOKE UPDATE, DELETE, TRUNCATE ON consumed_refresh_tokens FROM krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609050004');
COMMIT;
