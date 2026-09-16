BEGIN;

-- Поверхность миграции FND-API-52: связь основы со стоимостью и скидкой
-- Ограничения:
--   orders: orders_base_equals_subtotal_minus_discount (base_amount = subtotal_amount - discount_amount)
--   order_lines: order_lines_base_equals_gross_minus_discount (base_amount = gross_amount - discount_amount)

DO $$
BEGIN
  RAISE EXCEPTION 'не реализовано';
END $$;

INSERT INTO schema_migrations (version) VALUES ('202609160060');
COMMIT;
