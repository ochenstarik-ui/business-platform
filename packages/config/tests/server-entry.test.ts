import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const packageJsonPath = path.resolve(__dirname, '../package.json');

describe('FND-CFG-33: server entry without React', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('packages/config/package.json exports ./server entry with import and types', () => {
    const raw = fs.readFileSync(packageJsonPath, 'utf8');
    const pkg = JSON.parse(raw) as {
      exports?: Record<string, { import?: string; types?: string }>;
    };

    expect(pkg.exports).toBeDefined();
    expect(pkg.exports?.['./server']).toBeDefined();
    expect(pkg.exports?.['./server']?.import).toBe('./src/server.ts');
    expect(pkg.exports?.['./server']?.types).toBe('./src/server.ts');
  });

  it('control check: main entry cannot load when react throws an exception', async () => {
    vi.doMock('react', () => {
      throw new Error('React is blocked from loading');
    });

    await expect(import('../src/index.js')).rejects.toThrow();
  });

  it('server entry loads successfully when react is mocked to throw an exception', async () => {
    vi.doMock('react', () => {
      throw new Error('React is blocked from loading');
    });

    const serverModule = await import('../src/server.js');
    expect(serverModule).toBeDefined();
  });

  it('completeness check: server entry exports match main entry exports minus exports of ThemeProvider and useTheme modules', async () => {
    vi.doUnmock('react');
    vi.resetModules();

    const mainModule = (await import('../src/index.js')) as Record<string, unknown>;
    const serverModule = (await import('../src/server.js')) as Record<string, unknown>;
    const themeProviderModule = (await import('../src/theme/ThemeProvider.js')) as Record<string, unknown>;
    const useThemeModule = (await import('../src/theme/useTheme.js')) as Record<string, unknown>;

    const excludedKeys = new Set([
      ...Object.keys(themeProviderModule),
      ...Object.keys(useThemeModule),
    ]);

    const mainExports = Object.keys(mainModule);
    const serverExports = Object.keys(serverModule);

    const stringSort = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

    const sortedServerExports = serverExports.slice().sort(stringSort);
    const expectedExports = mainExports
      .filter((name) => !excludedKeys.has(name))
      .sort(stringSort);

    expect(sortedServerExports).toEqual(expectedExports);
  });

  it('server entry does not export ThemeContext', async () => {
    vi.doUnmock('react');
    vi.resetModules();

    const serverModule = (await import('../src/server.js')) as Record<string, unknown>;
    expect(serverModule).not.toHaveProperty('ThemeContext');
    expect('ThemeContext' in serverModule).toBe(false);
  });
});
