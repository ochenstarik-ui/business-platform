BEGIN;

-- The worker serves every tenant the installation has. The queue tables are under row level
-- security and the application role cannot list tenants on its own, so the list came from an
-- environment variable — a second picture of the same thing: create an organization in the
-- cabinet and the worker would silently never serve it until someone edited that variable.
--
-- One picture instead: the database itself answers who the tenants are. The function is the
-- only way the application role sees the whole table, it returns nothing but identifiers, and
-- it is granted exactly like resolve_tenant_by_domain.
CREATE OR REPLACE FUNCTION worker_tenant_ids()
RETURNS TABLE (tenant_id VARCHAR(26))
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $function$
  SELECT tenants.id
  FROM public.tenants
  ORDER BY tenants.id;
$function$;

REVOKE ALL ON FUNCTION worker_tenant_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION worker_tenant_ids() TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609190030');

COMMIT;
