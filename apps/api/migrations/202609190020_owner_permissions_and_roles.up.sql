BEGIN;

CREATE OR REPLACE FUNCTION generate_ulid() RETURNS VARCHAR(26) AS $$
DECLARE
  encoding TEXT := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  time_part BIGINT;
  ulid TEXT := '';
  i INT;
  rand_val INT;
BEGIN
  time_part := (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT;
  FOR i IN REVERSE 9..0 LOOP
    ulid := ulid || substr(encoding, (((time_part >> (i * 5)) & 31)::INT) + 1, 1);
  END LOOP;
  FOR i IN 1..16 LOOP
    rand_val := floor(random() * 32)::INT;
    ulid := ulid || substr(encoding, rand_val + 1, 1);
  END LOOP;
  RETURN ulid;
END;
$$ LANGUAGE plpgsql VOLATILE;

-- 1. Rename the tenant creator's role to 'owner' where the tenant has no 'owner' role yet.
-- The creator is the tenant's earliest user (users.created_at, then users.id as the tie-break);
-- the role renamed is the 'admin' role bound to that user through user_roles. Exactly one role
-- per tenant is renamed: DISTINCT ON (tenant_id) with a fixed order (roles.created_at, roles.id).
-- An 'admin' role that is not the creator's stays 'admin'.
UPDATE roles
SET name = 'owner'
WHERE id IN (
  SELECT DISTINCT ON (r.tenant_id) r.id
  FROM roles r
  JOIN user_roles ur ON ur.tenant_id = r.tenant_id AND ur.role_id = r.id
  JOIN users creator ON creator.tenant_id = ur.tenant_id AND creator.id = ur.user_id
  WHERE r.name = 'admin'
    AND creator.id = (
      SELECT first_user.id
      FROM users first_user
      WHERE first_user.tenant_id = r.tenant_id
      ORDER BY first_user.created_at, first_user.id
      LIMIT 1
    )
    AND NOT EXISTS (
      SELECT 1 FROM roles existing_owner
      WHERE existing_owner.tenant_id = r.tenant_id AND existing_owner.name = 'owner'
    )
  ORDER BY r.tenant_id, r.created_at, r.id
);

-- 2. The default set of every organization role, written once. The owner list is the full api
-- set (ALL_API_PERMISSIONS in apps/api/src/permissions.ts), the other lists are
-- DEFAULT_ROLE_PERMISSIONS from the same file; apps/api/tests/owner-roles-migration.test.ts
-- compares this table with the code and fails on any difference in either direction.
CREATE TEMP TABLE role_defaults (
  name TEXT PRIMARY KEY,
  permissions TEXT[] NOT NULL
) ON COMMIT DROP;

INSERT INTO role_defaults (name, permissions) VALUES
  ('owner', ARRAY[
    'contacts:read',
    'contacts:write',
    'context:read',
    'invites:read',
    'invites:write',
    'members:read',
    'members:write',
    'orders:read',
    'orders:write',
    'organization:read',
    'organization:write',
    'records:read',
    'records:write',
    'session:revoke',
    'settings:read',
    'settings:write'
  ]),
  ('admin', ARRAY[
    'contacts:read',
    'contacts:write',
    'context:read',
    'invites:read',
    'invites:write',
    'members:read',
    'members:write',
    'orders:read',
    'orders:write',
    'organization:read',
    'records:read',
    'records:write',
    'session:revoke',
    'settings:read'
  ]),
  ('member', ARRAY[
    'contacts:read',
    'context:read',
    'orders:read',
    'records:read'
  ]),
  ('guest', ARRAY[
    'context:read'
  ]);

-- 3. Give every existing owner role the complete owner set, keeping whatever it already holds.
-- Only the 'owner' role is touched.
UPDATE roles
SET permissions = ARRAY(
  SELECT DISTINCT p
  FROM unnest(roles.permissions || role_defaults.permissions) AS p
  ORDER BY p
)
FROM role_defaults
WHERE role_defaults.name = 'owner'
  AND roles.name = 'owner';

-- 4. Every tenant gets every organization role it still lacks, each with its default set.
INSERT INTO roles (id, tenant_id, name, permissions)
SELECT generate_ulid(), t.id, d.name, d.permissions
FROM tenants t
CROSS JOIN role_defaults d
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = d.name
);

INSERT INTO schema_migrations (version) VALUES ('202609190020')
ON CONFLICT (version) DO NOTHING;

COMMIT;
