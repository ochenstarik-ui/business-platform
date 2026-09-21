BEGIN;

DROP FUNCTION IF EXISTS find_login_principals(TEXT);
DROP FUNCTION IF EXISTS find_tenant_login_principal(TEXT, TEXT);

CREATE OR REPLACE FUNCTION find_tenant_login_principal(
  candidate_domain TEXT DEFAULT NULL,
  candidate_email TEXT DEFAULT NULL,
  candidate_tenant_id TEXT DEFAULT NULL,
  candidate_user_id TEXT DEFAULT NULL
)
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
    AND (
      (candidate_tenant_id IS NOT NULL AND candidate_user_id IS NOT NULL
       AND users.tenant_id = candidate_tenant_id AND users.id = candidate_user_id)
      OR
      (candidate_domain IS NOT NULL AND candidate_email IS NOT NULL
       AND lower(users.email) = lower(candidate_email)
       AND EXISTS (
         SELECT 1 FROM public.tenant_domains
         WHERE tenant_domains.tenant_id = users.tenant_id
           AND tenant_domains.domain = candidate_domain
       ))
      OR
      (candidate_domain IS NULL AND candidate_tenant_id IS NULL AND candidate_user_id IS NULL AND candidate_email IS NOT NULL
       AND lower(users.email) = lower(candidate_email))
    )
  ORDER BY users.tenant_id, users.id
  LIMIT 16;
$function$;

REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_tenant_login_principal(TEXT, TEXT, TEXT, TEXT) TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609210010');
COMMIT;
