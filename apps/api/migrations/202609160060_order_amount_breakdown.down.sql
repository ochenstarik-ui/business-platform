BEGIN;

ALTER TABLE orders
  DROP CONSTRAINT orders_base_equals_subtotal_minus_discount;

ALTER TABLE order_lines
  DROP CONSTRAINT order_lines_base_equals_gross_minus_discount;

DELETE FROM schema_migrations WHERE version = '202609160060';
COMMIT;
