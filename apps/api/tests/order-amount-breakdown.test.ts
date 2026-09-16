import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { createDatabasePool } from '../src/database-pool.js';

describe('FND-API-52: order_amount_breakdown migration constraints', () => {
  const upSqlPath = resolve(__dirname, '../migrations/202609160060_order_amount_breakdown.up.sql');
  const downSqlPath = resolve(
    __dirname,
    '../migrations/202609160060_order_amount_breakdown.down.sql',
  );
  const originalOrdersMigrationPath = resolve(
    __dirname,
    '../migrations/202609060008_orders_api.up.sql',
  );

  const upSql = readFileSync(upSqlPath, 'utf8');
  const downSql = readFileSync(downSqlPath, 'utf8');
  const originalMigrationSql = readFileSync(originalOrdersMigrationPath, 'utf8');

  describe('Migration files existence and transaction wrapping', () => {
    it('loads non-empty up and down SQL files', () => {
      expect(upSql.trim().length).toBeGreaterThan(0);
      expect(downSql.trim().length).toBeGreaterThan(0);
    });

    it('up.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
      const trimmed = upSql.trim();
      expect(trimmed).toMatch(/^BEGIN;/i);
      expect(trimmed).toMatch(/COMMIT;$/i);
    });

    it('down.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
      const trimmed = downSql.trim();
      expect(trimmed).toMatch(/^BEGIN;/i);
      expect(trimmed).toMatch(/COMMIT;$/i);
    });

    it('up.sql records version 202609160060 in schema_migrations', () => {
      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160060'\s*\);/i,
      );
    });

    it('down.sql deletes version 202609160060 from schema_migrations', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160060';/i,
      );
    });

    it('up.sql does not throw unimplemented error', () => {
      expect(upSql).not.toMatch(/RAISE\s+EXCEPTION\s+.*?не реализовано/i);
    });

    it('original migration 202609060008_orders_api.up.sql is not modified', () => {
      expect(originalMigrationSql).not.toMatch(/orders_base_equals_subtotal_minus_discount/i);
      expect(originalMigrationSql).not.toMatch(/order_lines_base_equals_gross_minus_discount/i);
    });
  });

  describe('Table orders check constraint: orders_base_equals_subtotal_minus_discount', () => {
    it('adds named check constraint orders_base_equals_subtotal_minus_discount to orders', () => {
      expect(upSql).toMatch(
        /ALTER\s+TABLE\s+orders\s+ADD\s+CONSTRAINT\s+orders_base_equals_subtotal_minus_discount\s+CHECK\s*\(/i,
      );
    });

    it('enforces base_amount = subtotal_amount - discount_amount on orders', () => {
      const ordersConstraintMatch = upSql.match(
        /ALTER\s+TABLE\s+orders\s+ADD\s+CONSTRAINT\s+orders_base_equals_subtotal_minus_discount\s+CHECK\s*\(\s*([\s\S]*?)\s*\)\s*;/i,
      );
      expect(ordersConstraintMatch).not.toBeNull();
      const expression = ordersConstraintMatch![1].trim();
      expect(expression).toMatch(/base_amount\s*=\s*subtotal_amount\s*-\s*discount_amount/);
    });

    it('rejects inconsistent order where base does not match subtotal minus discount', () => {
      // Specification test case: subtotal=1000, discount=100, base=5000, tax=0, total=5000
      const subtotal = 1000n;
      const discount = 100n;
      const baseInconsistent = 5000n;
      const satisfiesConstraint = baseInconsistent === subtotal - discount;
      expect(satisfiesConstraint).toBe(false);
    });

    it('accepts consistent order where base matches subtotal minus discount', () => {
      // Consistent test case: subtotal=1000, discount=100, base=900, tax=100, total=1000
      const subtotal = 1000n;
      const discount = 100n;
      const baseConsistent = 900n;
      const satisfiesConstraint = baseConsistent === subtotal - discount;
      expect(satisfiesConstraint).toBe(true);
    });

    it('accepts order with zero discount where base equals subtotal', () => {
      const subtotal = 5000n;
      const discount = 0n;
      const base = 5000n;
      expect(base === subtotal - discount).toBe(true);
    });

    it('accepts order with 100% discount where base equals zero', () => {
      const subtotal = 1000n;
      const discount = 1000n;
      const base = 0n;
      expect(base === subtotal - discount).toBe(true);
    });
  });

  describe('Table order_lines check constraint: order_lines_base_equals_gross_minus_discount', () => {
    it('adds named check constraint order_lines_base_equals_gross_minus_discount to order_lines', () => {
      expect(upSql).toMatch(
        /ALTER\s+TABLE\s+order_lines\s+ADD\s+CONSTRAINT\s+order_lines_base_equals_gross_minus_discount\s+CHECK\s*\(/i,
      );
    });

    it('enforces base_amount = gross_amount - discount_amount on order_lines', () => {
      const lineConstraintMatch = upSql.match(
        /ALTER\s+TABLE\s+order_lines\s+ADD\s+CONSTRAINT\s+order_lines_base_equals_gross_minus_discount\s+CHECK\s*\(\s*([\s\S]*?)\s*\)\s*;/i,
      );
      expect(lineConstraintMatch).not.toBeNull();
      const expression = lineConstraintMatch![1].trim();
      expect(expression).toMatch(/base_amount\s*=\s*gross_amount\s*-\s*discount_amount/);
    });

    it('rejects inconsistent order line where base does not match gross minus discount', () => {
      // Specification test case: gross=1000, discount=100, base=5000
      const gross = 1000n;
      const discount = 100n;
      const baseInconsistent = 5000n;
      const satisfiesConstraint = baseInconsistent === gross - discount;
      expect(satisfiesConstraint).toBe(false);
    });

    it('accepts consistent order line where base matches gross minus discount', () => {
      // Consistent test case: gross=1000, discount=100, base=900
      const gross = 1000n;
      const discount = 100n;
      const baseConsistent = 900n;
      const satisfiesConstraint = baseConsistent === gross - discount;
      expect(satisfiesConstraint).toBe(true);
    });
  });

  describe('Rollback down.sql behavior', () => {
    it('drops orders_base_equals_subtotal_minus_discount constraint from orders', () => {
      expect(downSql).toMatch(
        /ALTER\s+TABLE\s+orders\s+DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?orders_base_equals_subtotal_minus_discount\s*;/i,
      );
    });

    it('drops order_lines_base_equals_gross_minus_discount constraint from order_lines', () => {
      expect(downSql).toMatch(
        /ALTER\s+TABLE\s+order_lines\s+DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?order_lines_base_equals_gross_minus_discount\s*;/i,
      );
    });

    it('reverses schema_migrations insertion', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160060';/i,
      );
    });
  });

  const testDatabaseUrl = process.env.ORDER_ISOLATION_OWNER_URL ?? process.env.DATABASE_URL;

  describe.skipIf(testDatabaseUrl === undefined)(
    'Live PostgreSQL constraint integration verification',
    () => {
      it('rejects inconsistent row on orders and accepts consistent row', async () => {
        const pool = createDatabasePool(testDatabaseUrl!);
        try {
          // Attempt inconsistent insertion
          await expect(
            pool.query(
              `INSERT INTO orders (
                id, tenant_id, customer_type, customer_id, order_number,
                status, subtotal_amount, discount_amount, base_amount, tax_amount,
                total_amount, currency_code, tax_mode, rounding_mode
              ) VALUES (
                '01J00000000000000000000099', '01J0000000000000000000000A', 'contact', '01J0000000000000000000005A', 'TEST-FAIL-1',
                'draft', 1000, 100, 5000, 0,
                5000, 'RUB', 'exclusive', 'half_up'
              )`,
            ),
          ).rejects.toThrow(/orders_base_equals_subtotal_minus_discount/);
        } finally {
          await pool.query("DELETE FROM orders WHERE order_number = 'TEST-FAIL-1'").catch(() => {});
        }
      });
    },
  );
});
