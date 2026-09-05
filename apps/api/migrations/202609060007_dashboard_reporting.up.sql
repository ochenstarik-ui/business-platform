BEGIN;

ALTER TABLE tenants
  ADD COLUMN base_currency_code CHAR(3) NOT NULL DEFAULT 'RUB',
  ADD COLUMN timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD CONSTRAINT tenants_base_currency_iso4217 CHECK (base_currency_code ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT tenants_timezone_not_empty CHECK (length(trim(timezone)) > 0);

CREATE TABLE warehouses (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  name VARCHAR(255) NOT NULL,
  type VARCHAR(16) NOT NULL DEFAULT 'main' CHECK (type IN ('main', 'transit', 'virtual')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT warehouses_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id)
);

CREATE UNIQUE INDEX warehouses_tenant_name_active_idx
  ON warehouses (tenant_id, name)
  WHERE deleted_at IS NULL;

CREATE TABLE orders (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  customer_type VARCHAR(16) NOT NULL CHECK (customer_type IN ('contact', 'company')),
  customer_id VARCHAR(26) NOT NULL,
  warehouse_id VARCHAR(26),
  order_number VARCHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL
    CHECK (status IN ('draft', 'confirmed', 'paid', 'fulfillment', 'completed', 'cancelled', 'returned')),
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  currency_code CHAR(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT orders_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT orders_customer_id_ulid CHECK (customer_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, order_number),
  FOREIGN KEY (tenant_id, warehouse_id) REFERENCES warehouses(tenant_id, id)
);

CREATE INDEX orders_tenant_created_active_idx
  ON orders (tenant_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX orders_tenant_warehouse_created_active_idx
  ON orders (tenant_id, warehouse_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX orders_tenant_customer_created_active_idx
  ON orders (tenant_id, customer_type, customer_id, created_at DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX companies_tenant_created_active_idx
  ON companies (tenant_id, created_at)
  WHERE deleted_at IS NULL;

ALTER TABLE warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE warehouses FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON warehouses
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON orders
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT SELECT ON warehouses, orders TO krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609060007');
COMMIT;
