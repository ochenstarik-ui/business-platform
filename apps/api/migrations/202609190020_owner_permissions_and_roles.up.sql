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

-- 1. If an existing tenant has role 'admin' and no role 'owner', rename 'admin' to 'owner'
-- only for the role associated with the tenant creator (earliest user of the tenant).
UPDATE roles
SET name = 'owner'
WHERE roles.id IN (
  SELECT (
    SELECT ur.role_id
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id AND r.tenant_id = t.id
    WHERE ur.tenant_id = t.id
      AND ur.user_id = (
        SELECT u.id
        FROM users u
        WHERE u.tenant_id = t.id
        ORDER BY u.created_at ASC, u.id ASC
        LIMIT 1
      )
      AND r.name = 'admin'
    ORDER BY ur.created_at ASC, ur.role_id ASC
    LIMIT 1
  ) AS role_id
  FROM tenants t
  WHERE NOT EXISTS (
    SELECT 1 FROM roles r2 WHERE r2.tenant_id = t.id AND r2.name = 'owner'
  )
) AND roles.id IS NOT NULL;

-- 2. Give the owner role the complete list of 16 permissions without duplicating existing ones.
-- Must be ONLY for role 'owner'!
UPDATE roles
SET permissions = ARRAY(
  SELECT DISTINCT p
  FROM unnest(
    roles.permissions || ARRAY[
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
    ]::text[]
  ) AS p
  ORDER BY p
)
WHERE name = 'owner';

-- 3. Ensure all standard roles exist for each tenant: 'owner', 'admin', 'member', 'guest'.
-- Insert missing 'owner' if any tenant still lacks it
INSERT INTO roles (id, tenant_id, name, permissions)
SELECT generate_ulid(), t.id, 'owner', ARRAY[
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
]::text[]
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'owner'
);

-- Insert missing 'admin'
INSERT INTO roles (id, tenant_id, name, permissions)
SELECT generate_ulid(), t.id, 'admin', ARRAY[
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
]::text[]
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'admin'
);

-- Insert missing 'member'
INSERT INTO roles (id, tenant_id, name, permissions)
SELECT generate_ulid(), t.id, 'member', ARRAY[
  'contacts:read',
  'context:read',
  'orders:read',
  'records:read'
]::text[]
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'member'
);

-- Insert missing 'guest'
INSERT INTO roles (id, tenant_id, name, permissions)
SELECT generate_ulid(), t.id, 'guest', ARRAY[
  'context:read'
]::text[]
FROM tenants t
WHERE NOT EXISTS (
  SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = 'guest'
);

INSERT INTO schema_migrations (version) VALUES ('202609190020')
ON CONFLICT (version) DO NOTHING;

COMMIT;
