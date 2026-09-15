BEGIN;

CREATE TABLE tenant_domains (
  domain VARCHAR(63) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('primary', 'custom')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tenant_domains_domain_format CHECK (
    domain ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'
    AND char_length(domain) BETWEEN 3 AND 63
    AND domain NOT LIKE '%--%'
  )
);

CREATE UNIQUE INDEX tenant_domains_primary_idx
  ON tenant_domains (tenant_id)
  WHERE kind = 'primary';

ALTER TABLE tenant_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tenant_domains
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_domains TO krona_app;

CREATE FUNCTION resolve_tenant_by_domain(candidate TEXT)
RETURNS TABLE (
  tenant_id VARCHAR(26),
  tenant_name VARCHAR(255),
  default_locale VARCHAR(35)
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $function$
  SELECT
    tenants.id AS tenant_id,
    tenants.name AS tenant_name,
    tenants.default_locale
  FROM public.tenant_domains
  JOIN public.tenants ON tenants.id = tenant_domains.tenant_id
  WHERE tenant_domains.domain = candidate;
$function$;

REVOKE ALL ON FUNCTION resolve_tenant_by_domain(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resolve_tenant_by_domain(TEXT) TO krona_app;

ALTER TABLE tenants
  ADD COLUMN mfa_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN mfa_required_since TIMESTAMPTZ NULL;

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  SELECT conname INTO v_constraint_name
  FROM pg_constraint
  WHERE conrelid = 'public.auth_login_attempts'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%scope%';

  IF v_constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE auth_login_attempts DROP CONSTRAINT %I', v_constraint_name);
  END IF;
END $$;

ALTER TABLE auth_login_attempts
  ADD CONSTRAINT auth_login_attempts_scope_check
  CHECK (scope IN ('account', 'source', 'domain'));

INSERT INTO schema_migrations (version) VALUES ('202609160010');
COMMIT;
