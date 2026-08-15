import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';
import { writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Module Boundaries and Architecture Invariants (F-01 / PILOT-1-CODEBASE-LAYOUT)', () => {
  const eslint = new ESLint();

  it('should pass boundary checks on clean codebase', async () => {
    const results = await eslint.lintFiles([
      'packages/*/src/**/*.ts',
      'packages/modules/*/src/**/*.ts',
      'apps/*/src/**/*.ts',
      'tools/*/src/**/*.ts',
    ]);
    const errorCount = results.reduce((acc, r) => acc + r.errorCount, 0);
    expect(errorCount).toBe(0);
  });

  it('should FAIL build/lint when a core package attempts to import a domain module', async () => {
    const testFile = resolve('packages/core/src/forbidden-boundary-import.ts');
    const invalidCode = `import { CrmService } from '@business-platform/module-crm';\nexport const crm = new CrmService();\n`;

    try {
      writeFileSync(testFile, invalidCode, 'utf8');
      const results = await eslint.lintFiles([testFile]);
      const boundaryErrors = results[0]?.messages.filter(
        (m) => m.ruleId === 'boundaries/dependencies',
      );

      expect(boundaryErrors).toBeDefined();
      expect(boundaryErrors!.length).toBeGreaterThan(0);
      expect(boundaryErrors![0]?.message).toMatch(/There is no policy allowing dependencies from elements of type "core" to elements of type "module"/);
    } finally {
      try {
        unlinkSync(testFile);
      } catch {
        // ignore cleanup error
      }
    }
  });

  it('should FAIL build/lint when a domain module imports another domain module directly', async () => {
    const testFile = resolve('packages/modules/inventory/src/forbidden-crm-import.ts');
    const invalidCode = `import { CrmService } from '@business-platform/module-crm';\nexport const crm = new CrmService();\n`;

    try {
      writeFileSync(testFile, invalidCode, 'utf8');
      const results = await eslint.lintFiles([testFile]);
      const boundaryErrors = results[0]?.messages.filter(
        (m) => m.ruleId === 'boundaries/dependencies',
      );

      expect(boundaryErrors).toBeDefined();
      expect(boundaryErrors!.length).toBeGreaterThan(0);
      expect(boundaryErrors![0]?.message).toMatch(/There is no policy allowing dependencies from elements of type "module".*moduleName="inventory".*to elements of type "module".*moduleName="crm"/);
    } finally {
      try {
        unlinkSync(testFile);
      } catch {
        // ignore cleanup error
      }
    }
  });

  it('should FAIL build/lint when UI package attempts to import domain module', async () => {
    const testFile = resolve('packages/ui/src/forbidden-order-import.ts');
    const invalidCode = `import { OrderService } from '@business-platform/module-orders';\nexport const orders = new OrderService();\n`;

    try {
      writeFileSync(testFile, invalidCode, 'utf8');
      const results = await eslint.lintFiles([testFile]);
      const boundaryErrors = results[0]?.messages.filter(
        (m) => m.ruleId === 'boundaries/dependencies',
      );

      expect(boundaryErrors).toBeDefined();
      expect(boundaryErrors!.length).toBeGreaterThan(0);
      expect(boundaryErrors![0]?.message).toMatch(/There is no policy allowing dependencies from elements of type "ui" to elements of type "module"/);
    } finally {
      try {
        unlinkSync(testFile);
      } catch {
        // ignore cleanup error
      }
    }
  });
});
