BEGIN;

ALTER TABLE orders
  ADD COLUMN deal_id VARCHAR(26),
  ADD COLUMN subtotal_amount BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  ADD COLUMN discount_amount BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN base_amount BIGINT NOT NULL DEFAULT 0 CHECK (base_amount >= 0),
  ADD COLUMN tax_amount BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  ADD COLUMN tax_mode VARCHAR(16) NOT NULL DEFAULT 'exclusive'
    CHECK (tax_mode IN ('exclusive', 'inclusive')),
  ADD COLUMN rounding_mode VARCHAR(16) NOT NULL DEFAULT 'half_up'
    CHECK (rounding_mode IN ('half_up', 'half_even', 'down', 'up')),
  ADD CONSTRAINT orders_deal_id_ulid CHECK (
    deal_id IS NULL OR deal_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  );

-- Preserve a self-consistent breakdown for rows created by the dashboard
-- foundation migration before detailed order pricing existed.
UPDATE orders
SET subtotal_amount = total_amount,
    base_amount = total_amount;

ALTER TABLE orders
  ALTER COLUMN subtotal_amount DROP DEFAULT,
  ALTER COLUMN discount_amount DROP DEFAULT,
  ALTER COLUMN base_amount DROP DEFAULT,
  ALTER COLUMN tax_amount DROP DEFAULT,
  ADD CONSTRAINT orders_discount_within_subtotal CHECK (
    discount_amount <= subtotal_amount
  ),
  ADD CONSTRAINT orders_total_breakdown CHECK (
    total_amount = base_amount + tax_amount
  ),
  ADD CONSTRAINT orders_tenant_id_currency_unique
    UNIQUE (tenant_id, id, currency_code);

CREATE TABLE order_lines (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  order_id VARCHAR(26) NOT NULL,
  product_variant_id VARCHAR(26) NOT NULL,
  name_snapshot VARCHAR(255) NOT NULL,
  sku_snapshot VARCHAR(64) NOT NULL,
  quantity BIGINT NOT NULL CHECK (quantity > 0),
  unit_price BIGINT NOT NULL CHECK (unit_price >= 0),
  gross_amount BIGINT NOT NULL CHECK (gross_amount >= 0),
  discount_amount BIGINT NOT NULL CHECK (discount_amount >= 0),
  base_amount BIGINT NOT NULL CHECK (base_amount >= 0),
  tax_amount BIGINT NOT NULL CHECK (tax_amount >= 0),
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  currency_code CHAR(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  CONSTRAINT order_lines_id_ulid CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT order_lines_order_id_ulid CHECK (order_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT order_lines_product_variant_id_ulid CHECK (
    product_variant_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  ),
  CONSTRAINT order_lines_discount_within_gross CHECK (
    discount_amount <= gross_amount
  ),
  CONSTRAINT order_lines_total_breakdown CHECK (
    total_amount = base_amount + tax_amount
  ),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id, currency_code)
    REFERENCES orders(tenant_id, id, currency_code) ON DELETE RESTRICT
);

CREATE INDEX order_lines_tenant_order_active_idx
  ON order_lines (tenant_id, order_id, id)
  WHERE deleted_at IS NULL;
CREATE INDEX order_lines_tenant_variant_active_idx
  ON order_lines (tenant_id, product_variant_id, id)
  WHERE deleted_at IS NULL;

CREATE TABLE order_state_transitions (
  id VARCHAR(26) PRIMARY KEY,
  tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
  order_id VARCHAR(26) NOT NULL,
  from_status VARCHAR(16) NOT NULL,
  to_status VARCHAR(16) NOT NULL,
  event VARCHAR(32) NOT NULL,
  actor_id VARCHAR(26) NOT NULL,
  reason VARCHAR(500),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT order_state_transitions_id_ulid CHECK (
    id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  ),
  CONSTRAINT order_state_transitions_actor_id_ulid CHECK (
    actor_id ~ '^[0-9A-HJKMNP-TV-Z]{26}$'
  ),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, actor_id) REFERENCES users(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX order_state_transitions_tenant_order_idx
  ON order_state_transitions (tenant_id, order_id, occurred_at, id);

ALTER TABLE order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_lines
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

ALTER TABLE order_state_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_state_transitions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_state_transitions
  USING (tenant_id = current_tenant_id())
  WITH CHECK (tenant_id = current_tenant_id());

GRANT INSERT, UPDATE, DELETE ON orders TO krona_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON order_lines TO krona_app;
GRANT SELECT, INSERT ON order_state_transitions TO krona_app;
REVOKE UPDATE, DELETE, TRUNCATE ON order_state_transitions FROM krona_app;

INSERT INTO schema_migrations (version) VALUES ('202609060008');
COMMIT;
