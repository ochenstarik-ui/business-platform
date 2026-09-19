import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  withTenantConnection,
  createInstalledModuleResolver,
  createDatabasePool,
  type DatabasePool,
  type DatabaseClient,
  type QueryResult,
  type ModuleAddress,
} from '../src/index.js';
import * as dbExports from '../src/index.js';

const currentDir = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(currentDir, '../../..');

interface SourceFile {
  readonly fullPath: string;
  readonly repoRelativePath: string;
}

/**
 * Normalizes any file path (Windows or POSIX) to a repo-relative POSIX path
 * starting with a forward slash (e.g. '/packages/db/src/database-pool.ts').
 * Replaces system path separators with '/' and strips the repo root.
 */
function toRepoRelativePath(filePath: string): string {
  const normFile = filePath.replaceAll('\\', '/');
  const normRoot = repoRoot.replaceAll('\\', '/');
  const rel = normFile.replace(normRoot, '');
  return rel.startsWith('/') ? rel : `/${rel}`;
}

function collectSourceFiles(dir: string): SourceFile[] {
  const results: SourceFile[] = [];
  if (!existsSync(dir)) return results;
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = resolve(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      if (entry !== 'node_modules' && entry !== 'dist' && entry !== '.turbo') {
        results.push(...collectSourceFiles(fullPath));
      }
    } else if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
      results.push({
        fullPath,
        repoRelativePath: toRepoRelativePath(fullPath),
      });
    }
  }
  return results;
}

describe('FND-WRK-12 — Shared Database Access in packages/db', () => {
  describe('Criterion 1 & 2: Single implementation across codebase, no duplicate implementations or aliases', () => {
    it('normalizes file paths to posix format across Windows and Linux separators', () => {
      expect(toRepoRelativePath(`${repoRoot}/packages/db/src/database-pool.ts`)).toBe(
        '/packages/db/src/database-pool.ts',
      );
      // Windows backslash style:
      const winRepoRoot = repoRoot.replaceAll('/', '\\');
      const winFilePath = `${winRepoRoot}\\packages\\db\\src\\database-pool.ts`;
      expect(toRepoRelativePath(winFilePath)).toBe('/packages/db/src/database-pool.ts');
    });

    it('finds exactly one implementation of withTenantConnection', () => {
      const srcFiles = [
        ...collectSourceFiles(resolve(repoRoot, 'packages/db/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/worker/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/api/src')),
      ];

      const matches: { file: string; line: number; content: string }[] = [];
      for (const file of srcFiles) {
        const content = readFileSync(file.fullPath, 'utf8');
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          if (/(?:async\s+)?function\s+withTenantConnection\s*(?:<[^>]+>)?\s*\(/.test(line)) {
            matches.push({ file: file.repoRelativePath, line: idx + 1, content: line.trim() });
          }
        });
      }

      expect(matches).toHaveLength(1);
      expect(matches[0]?.file).toBe('/packages/db/src/tenant-connection.ts');
    });

    it('finds exactly one implementation of pool creation (createDatabasePool)', () => {
      const srcFiles = [
        ...collectSourceFiles(resolve(repoRoot, 'packages/db/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/worker/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/api/src')),
      ];

      const matches: { file: string; line: number; content: string }[] = [];
      for (const file of srcFiles) {
        const content = readFileSync(file.fullPath, 'utf8');
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          if (/function\s+createDatabasePool\s*\(/.test(line)) {
            matches.push({ file: file.repoRelativePath, line: idx + 1, content: line.trim() });
          }
        });
      }

      expect(matches).toHaveLength(1);
      expect(matches[0]?.file).toBe('/packages/db/src/database-pool.ts');
    });

    it('finds exactly one implementation of installed module resolver (createInstalledModuleResolver)', () => {
      const srcFiles = [
        ...collectSourceFiles(resolve(repoRoot, 'packages/db/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/worker/src')),
        ...collectSourceFiles(resolve(repoRoot, 'apps/api/src')),
      ];

      const matches: { file: string; line: number; content: string }[] = [];
      for (const file of srcFiles) {
        const content = readFileSync(file.fullPath, 'utf8');
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          if (/function\s+createInstalledModuleResolver\s*\(/.test(line)) {
            matches.push({ file: file.repoRelativePath, line: idx + 1, content: line.trim() });
          }
        });
      }

      expect(matches).toHaveLength(1);
      expect(matches[0]?.file).toBe('/packages/db/src/module-address.ts');
    });

    it('worker src does not contain duplicate files database-pool.ts, tenant-connection.ts, or module-address.ts', () => {
      expect(existsSync(resolve(repoRoot, 'apps/worker/src/database-pool.ts'))).toBe(false);
      expect(existsSync(resolve(repoRoot, 'apps/worker/src/tenant-connection.ts'))).toBe(false);
      expect(existsSync(resolve(repoRoot, 'apps/worker/src/module-address.ts'))).toBe(false);
    });

    it('no second name or alias exported for createDatabasePool, withTenantConnection, createInstalledModuleResolver in @krona/db', () => {
      const exportedKeys = Object.keys(dbExports);

      expect(exportedKeys).toContain('createDatabasePool');
      expect(exportedKeys).toContain('withTenantConnection');
      expect(exportedKeys).toContain('createInstalledModuleResolver');

      const forbiddenAliases = [
        'createPool',
        'initPool',
        'getDatabasePool',
        'databasePool',
        'withTenant',
        'runWithTenant',
        'runInTenant',
        'executeWithTenant',
        'resolveModuleAddress',
        'moduleAddressResolver',
        'resolveServiceUrl',
      ];

      for (const alias of forbiddenAliases) {
        expect(exportedKeys).not.toContain(alias);
      }
    });
  });

  describe('Criterion 3: Mutation guards & Core behavior', () => {
    const TENANT_VALID = '01J8000000000000000000000A';

    interface MockClient extends DatabaseClient {
      readonly queries: { sql: string; parameters?: readonly unknown[] }[];
      released: boolean;
      destroyed: boolean;
    }

    function createMockClient(): MockClient {
      const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
      return {
        queries,
        released: false,
        destroyed: false,
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(
          sql: string,
          parameters?: readonly unknown[],
        ): Promise<QueryResult<Row>> {
          queries.push({ sql, parameters });
          return { rows: [], rowCount: 0 };
        },
        release(destroy?: boolean) {
          this.released = true;
          if (destroy) {
            this.destroyed = true;
          }
        },
      };
    }

    function createMockPool(client: MockClient): DatabasePool {
      return {
        connect: vi.fn().mockResolvedValue(client),
        query: vi.fn(),
        end: vi.fn(),
      };
    }

    it('Mutation guard 1: tenant setting MUST be local to transaction (is_local = true in set_config)', async () => {
      const client = createMockClient();
      const pool = createMockPool(client);

      await withTenantConnection(pool, TENANT_VALID, async () => {
        return 'success';
      });

      const setTenantQuery = client.queries.find((q) => q.sql.includes('app.tenant_id'));
      expect(setTenantQuery).toBeDefined();
      expect(setTenantQuery?.sql).toMatch(/set_config\('app\.tenant_id',\s*\$1,\s*true\)/);
    });

    it('Mutation guard 2: connection after failed rollback MUST be destroyed instead of returned to pool', async () => {
      const client = createMockClient();
      client.query = vi.fn().mockImplementation(async (sql: string) => {
        client.queries.push({ sql });
        if (sql === 'ROLLBACK') {
          throw new Error('rollback failed network timeout');
        }
        return { rows: [], rowCount: 0 };
      });
      const pool = createMockPool(client);

      await expect(
        withTenantConnection(pool, TENANT_VALID, async () => {
          throw new Error('work failed');
        }),
      ).rejects.toThrow();

      expect(client.destroyed).toBe(true);
      expect(client.released).toBe(true);
    });

    it('Mutation guard 3: disabled module MUST NOT be resolved as accessible', async () => {
      const client = createMockClient();
      client.query = vi.fn().mockResolvedValue({
        rows: [{ state: 'disabled', service_url: 'http://crm.service:8080' }],
        rowCount: 1,
      });

      const resolver = createInstalledModuleResolver(client, TENANT_VALID);
      const res = await resolver('crm');

      expect(res.state).toBe('disabled');
      expect((res as { address?: string }).address).toBeUndefined();
      expect(res.state).not.toBe('enabled');
    });

    it('Mutation guard 4: worker must NOT construct own pool or bypass withTenantConnection in worker pass', () => {
      const mainContent = readFileSync(resolve(repoRoot, 'apps/worker/src/main.ts'), 'utf8');
      const passContent = readFileSync(resolve(repoRoot, 'apps/worker/src/worker-pass.ts'), 'utf8');

      // Worker main must use createDatabasePool from @krona/db
      expect(mainContent).toMatch(/createDatabasePool/);
      expect(mainContent).not.toMatch(/new\s+Pool\s*\(/);

      // Worker pass must use withTenantConnection from @krona/db
      expect(passContent).toMatch(/withTenantConnection/);
    });

    it('createInstalledModuleResolver returns enabled and address when state is enabled and url is present', async () => {
      const client = createMockClient();
      client.query = vi.fn().mockResolvedValue({
        rows: [{ state: 'enabled', service_url: '  http://catalog:8080/  ' }],
        rowCount: 1,
      });

      const resolver = createInstalledModuleResolver(client, TENANT_VALID);
      const res = await resolver('catalog');

      expect(res).toEqual<ModuleAddress>({
        state: 'enabled',
        address: 'http://catalog:8080/',
      });
    });

    it('createInstalledModuleResolver returns not_installed when module row is absent', async () => {
      const client = createMockClient();
      client.query = vi.fn().mockResolvedValue({
        rows: [],
        rowCount: 0,
      });

      const resolver = createInstalledModuleResolver(client, TENANT_VALID);
      const res = await resolver('missing-module');

      expect(res).toEqual<ModuleAddress>({
        state: 'not_installed',
      });
    });

    it('withTenantConnection validates tenantId ULID', async () => {
      const client = createMockClient();
      const pool = createMockPool(client);

      await expect(
        withTenantConnection(pool, 'invalid-non-ulid', async () => 'ok'),
      ).rejects.toThrow();

      expect(client.queries).toHaveLength(0);
    });

    it('withTenantConnection sets optional session variables locally in transaction', async () => {
      const client = createMockClient();
      const pool = createMockPool(client);

      await withTenantConnection(
        pool,
        TENANT_VALID,
        async () => 'ok',
        {
          sessionVariables: {
            'app.user_id': '01J8000000000000000000000U',
            'app.request_id': 'req-12345',
          },
        },
      );

      const queryWithVars = client.queries.find((q) =>
        q.sql.includes('app.user_id') && q.sql.includes('app.request_id'),
      );
      expect(queryWithVars).toBeDefined();
      expect(queryWithVars?.sql).toMatch(/set_config\('app\.user_id',\s*\$2,\s*true\)/);
      expect(queryWithVars?.sql).toMatch(/set_config\('app\.request_id',\s*\$3,\s*true\)/);
    });
  });

  describe('Finding acceptance criteria: External driver resolution and no apps/** coupling', () => {
    it('packages/db/src does not reference apps/** or traverse to external application paths', () => {
      const srcFiles = collectSourceFiles(resolve(repoRoot, 'packages/db/src'));
      const violations: { file: string; line: number; content: string }[] = [];

      for (const file of srcFiles) {
        const content = readFileSync(file.fullPath, 'utf8');
        const lines = content.split('\n');
        lines.forEach((line, idx) => {
          if (/(?:apps\/|\.\.\/\.\.\/apps|\.\.\/apps)/.test(line)) {
            violations.push({
              file: file.repoRelativePath,
              line: idx + 1,
              content: line.trim(),
            });
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('createDatabasePool uses externally provided driver without filesystem lookups', async () => {
      const mockPoolInstance = {
        connect: vi.fn(),
        query: vi.fn(),
        end: vi.fn(),
      } as unknown as DatabasePool;
      const MockPool = vi.fn().mockImplementation(() => mockPoolInstance);

      const pool = await createDatabasePool('postgresql://user:pass@localhost:5432/db', {
        driver: { Pool: MockPool },
      });

      expect(MockPool).toHaveBeenCalled();
      expect(pool).toBe(mockPoolInstance);
    });

    it('failed driver resolution does not swallow error and names driver name and location', () => {
      const invalidLocation = '/nonexistent/krona/path/to/driver/runtime.js';

      expect(() =>
        createDatabasePool('postgresql://user:pass@localhost:5432/db', {
          driverLocation: invalidLocation,
        }),
      ).toThrowError(/Failed to load driver 'pg'/);
    });
  });
});

