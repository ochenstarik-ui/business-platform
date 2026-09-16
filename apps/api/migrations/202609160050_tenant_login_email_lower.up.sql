BEGIN;

CREATE OR REPLACE FUNCTION find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)
RETURNS TABLE (
  user_id VARCHAR(26),
  tenant_id VARCHAR(26),
  email VARCHAR(255),
  password_hash TEXT,
  locale VARCHAR(35),
  roles TEXT[],
  permissions TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $function$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END;
$function$;

REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_tenant_login_principal(TEXT, TEXT) TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609160050');
COMMIT;
