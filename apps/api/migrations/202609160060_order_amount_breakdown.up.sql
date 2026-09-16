BEGIN;

ALTER TABLE orders
  ADD CONSTRAINT orders_base_equals_subtotal_minus_discount CHECK (
    base_amount = subtotal_amount - discount_amount
  );

ALTER TABLE order_lines
  ADD CONSTRAINT order_lines_base_equals_gross_minus_discount CHECK (
    base_amount = gross_amount - discount_amount
  );

INSERT INTO schema_migrations (version) VALUES ('202609160060');
COMMIT;
