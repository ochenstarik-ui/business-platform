BEGIN;
REVOKE INSERT, UPDATE, DELETE ON orders FROM krona_app;
DROP TABLE order_state_transitions;
DROP TABLE order_lines;
ALTER TABLE orders
  DROP CONSTRAINT orders_tenant_id_currency_unique,
  DROP CONSTRAINT orders_total_breakdown,
  DROP CONSTRAINT orders_discount_within_subtotal,
  DROP CONSTRAINT orders_deal_id_ulid,
  DROP COLUMN rounding_mode,
  DROP COLUMN tax_mode,
  DROP COLUMN tax_amount,
  DROP COLUMN base_amount,
  DROP COLUMN discount_amount,
  DROP COLUMN subtotal_amount,
  DROP COLUMN deal_id;
DELETE FROM schema_migrations WHERE version = '202609060008';
COMMIT;
