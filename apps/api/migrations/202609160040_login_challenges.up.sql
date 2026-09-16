BEGIN;

CREATE TABLE login_challenges (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL,
  user_id VARCHAR(26) NOT NULL,
  secret_hash CHAR(64) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ NULL,
  failure_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)
);

ALTER TABLE login_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE login_challenges FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON login_challenges
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON login_challenges TO krona_app;

CREATE FUNCTION find_login_challenge(candidate_hash TEXT)
RETURNS TABLE (
  id VARCHAR(26),
  tenant_id VARCHAR(26),
  user_id VARCHAR(26),
  expires_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  failure_count INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $function$
  SELECT
    login_challenges.id,
    login_challenges.tenant_id,
    login_challenges.user_id,
    login_challenges.expires_at,
    login_challenges.consumed_at,
    login_challenges.failure_count
  FROM public.login_challenges
  WHERE login_challenges.secret_hash = candidate_hash;
$function$;

REVOKE ALL ON FUNCTION find_login_challenge(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_login_challenge(TEXT) TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609160040');
COMMIT;
