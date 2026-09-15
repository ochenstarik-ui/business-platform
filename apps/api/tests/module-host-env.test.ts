import * as fs from 'node:fs';
import type { Server } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MODULES_CONFIG_ENV,
  ModuleHostStartupError,
  resolveModuleHostFromEnvironment,
  startApi,
} from '../src/index.js';

function createValidManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = (overrides.id as string) ?? 'ru.krona.custom';
  const lastDot = id.lastIndexOf('.');
  const shortName = lastDot >= 0 ? id.slice(lastDot + 1) : id;
  return {
    id,
    name: `${shortName} Module`,
    dependencies: [],
    permissions: [`${shortName}.read`],
    entities: ['Item'],
    apiPrefix: `/api/v1/${shortName}`,
    state: 'enabled',
    ...overrides,
  };
}

describe('Module host environment configuration (FND-API-31)', () => {
  const servers: Server[] = [];
  let tempDirs: string[] = [];
  const originalEnv = process.env[MODULES_CONFIG_ENV];

  beforeEach(() => {
    delete process.env[MODULES_CONFIG_ENV];
  });

  afterEach(async () => {
    if (originalEnv !== undefined) {
      process.env[MODULES_CONFIG_ENV] = originalEnv;
    } else {
      delete process.env[MODULES_CONFIG_ENV];
    }

    await Promise.all(
      servers.splice(0).map((server) => {
        server.closeAllConnections();
        return new Promise<void>((resolve) => server.close(() => resolve()));
      }),
    );

    for (const dir of tempDirs.splice(0)) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors in test
      }
    }

    vi.restoreAllMocks();
  });

  function createTempConfigFile(content: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krona-mod-test-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, 'modules.json');
    fs.writeFileSync(filePath, content, 'utf-8');
    return filePath;
  }

  describe('Constant MODULES_CONFIG_ENV', () => {
    it('defines MODULES_CONFIG as environment variable name', () => {
      expect(MODULES_CONFIG_ENV).toBe('MODULES_CONFIG');
    });
  });

  describe('resolveModuleHostFromEnvironment', () => {
    it('returns undefined when environment variable is unset', () => {
      delete process.env[MODULES_CONFIG_ENV];
      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeUndefined();
    });

    it('returns undefined when options.env has no MODULES_CONFIG', () => {
      const host = resolveModuleHostFromEnvironment({ env: {} });
      expect(host).toBeUndefined();
    });

    it('returns undefined when environment variable is an empty string', () => {
      process.env[MODULES_CONFIG_ENV] = '';
      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeUndefined();
    });

    it('returns undefined when environment variable contains only whitespace', () => {
      process.env[MODULES_CONFIG_ENV] = '   \t\n  ';
      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeUndefined();
    });

    it('returns undefined when environment variable is an empty array string []', () => {
      process.env[MODULES_CONFIG_ENV] = '[]';
      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeUndefined();
    });

    it('returns undefined when environment variable points to an empty file', () => {
      const filePath = createTempConfigFile('');
      process.env[MODULES_CONFIG_ENV] = filePath;
      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeUndefined();
    });

    it('creates ModuleHost from inline JSON array with a single valid manifest', () => {
      const manifest = createValidManifest({ id: 'ru.krona.custom' });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeDefined();
      expect(host?.moduleIds).toEqual(['ru.krona.custom']);
    });

    it('creates ModuleHost from file path containing a valid JSON array of manifests', () => {
      const manifest = createValidManifest({ id: 'ru.krona.filemod' });
      const filePath = createTempConfigFile(JSON.stringify([manifest]));
      process.env[MODULES_CONFIG_ENV] = filePath;

      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeDefined();
      expect(host?.moduleIds).toEqual(['ru.krona.filemod']);
    });

    it('creates ModuleHost via MODULES_FILE fallback if MODULES_CONFIG is unset', () => {
      const manifest = createValidManifest({ id: 'ru.krona.fromfile' });
      const filePath = createTempConfigFile(JSON.stringify([manifest]));
      delete process.env[MODULES_CONFIG_ENV];
      process.env.MODULES_FILE = filePath;

      try {
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.fromfile']);
      } finally {
        delete process.env.MODULES_FILE;
      }
    });

    it('creates ModuleHost with multiple modules from array', () => {
      const m1 = createValidManifest({ id: 'ru.krona.first', apiPrefix: '/api/v1/first' });
      const m2 = createValidManifest({ id: 'ru.krona.second', apiPrefix: '/api/v1/second' });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([m1, m2]);

      const host = resolveModuleHostFromEnvironment();
      expect(host).toBeDefined();
      expect(host?.moduleIds).toEqual(['ru.krona.first', 'ru.krona.second']);
    });

    it('creates ModuleHost when passed custom env object in options', () => {
      const manifest = createValidManifest({ id: 'ru.krona.customenv' });
      const host = resolveModuleHostFromEnvironment({
        env: {
          [MODULES_CONFIG_ENV]: JSON.stringify([manifest]),
        },
      });
      expect(host).toBeDefined();
      expect(host?.moduleIds).toEqual(['ru.krona.customenv']);
    });

    it('throws ModuleHostStartupError when inline JSON is malformed syntax', () => {
      process.env[MODULES_CONFIG_ENV] = '{ bad json [';
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect((thrown as ModuleHostStartupError).name).toBe('ModuleHostStartupError');
      expect((thrown as ModuleHostStartupError).message.length).toBeGreaterThan(0);
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when path points to a non-existent file', () => {
      process.env[MODULES_CONFIG_ENV] = '/tmp/non-existent-krona-manifests-path.json';
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect((thrown as ModuleHostStartupError).name).toBe('ModuleHostStartupError');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when file contains invalid JSON', () => {
      const filePath = createTempConfigFile('{ invalid json content');
      process.env[MODULES_CONFIG_ENV] = filePath;
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect((thrown as ModuleHostStartupError).name).toBe('ModuleHostStartupError');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when JSON content is an object rather than an array', () => {
      process.env[MODULES_CONFIG_ENV] = JSON.stringify({ not: 'an array' });
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when manifest in array fails validation (missing required fields)', () => {
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([{ id: 'bad-manifest-no-name' }]);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when manifest has invalid state value', () => {
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([
        createValidManifest({ state: 'unknown_state' }),
      ]);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('throws ModuleHostStartupError when manifest array contains duplicates', () => {
      const manifest = createValidManifest({ id: 'ru.krona.duplicate' });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest, manifest]);
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        resolveModuleHostFromEnvironment();
      } catch (err) {
        thrown = err;
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });
  });

  describe('startApi startup lifecycle', () => {
    it('fails startup and logs when MODULES_CONFIG is invalid', async () => {
      process.env[MODULES_CONFIG_ENV] = '{ broken config';
      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
      };
      const savedEnv: Record<string, string | undefined> = {};
      for (const [key, value] of Object.entries(requiredEnv)) {
        savedEnv[key] = process.env[key];
        process.env[key] = value;
      }
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      let thrown: unknown;
      try {
        await startApi();
      } catch (err) {
        thrown = err;
      } finally {
        for (const [key, value] of Object.entries(savedEnv)) {
          if (value !== undefined) {
            process.env[key] = value;
          } else {
            delete process.env[key];
          }
        }
      }

      expect(thrown).toBeInstanceOf(ModuleHostStartupError);
      expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
      expect(consoleErrorSpy).toHaveBeenCalled();
    });

    it('initializes application with module host when valid MODULES_CONFIG is provided, and without host when unset', async () => {
      const http = await import('node:http');
      const originalListen = http.Server.prototype.listen;
      const listenSpy = vi.spyOn(http.Server.prototype, 'listen').mockImplementation(function (
        this: Server,
        ...args: Parameters<typeof originalListen>
      ) {
        servers.push(this);
        return Reflect.apply(originalListen, this, args) as Server;
      });

      const moduleHostEnv = await import('../src/module-host-env.js');
      const originalResolve = moduleHostEnv.resolveModuleHostFromEnvironment;
      const resolveSpy = vi
        .spyOn(moduleHostEnv, 'resolveModuleHostFromEnvironment')
        .mockImplementation((...args: Parameters<typeof originalResolve>) => {
          return originalResolve(...args);
        });

      const dbPoolModule = await import('../src/database-pool.js');
      const fakePool = {
        query: vi.fn(),
        connect: vi.fn(),
        end: vi.fn(),
        on: vi.fn(),
      };
      const poolSpy = vi.spyOn(dbPoolModule, 'createDatabasePool').mockImplementation(() => {
        return fakePool as unknown as ReturnType<typeof dbPoolModule.createDatabasePool>;
      });

      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
        AUTH_RATE_LIMIT_SECRET: '01234567890123456789012345678901',
        PORT: '0',
      };
      const savedEnv: Record<string, string | undefined> = {};
      for (const [key, value] of Object.entries(requiredEnv)) {
        savedEnv[key] = process.env[key];
        process.env[key] = value;
      }

      try {
        // Case 1: When valid MODULES_CONFIG is provided, startApi resolves and provides ModuleHost
        const manifest = createValidManifest({ id: 'ru.krona.custom' });
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

        await startApi();
        expect(resolveSpy).toHaveBeenCalled();
        const callResultWithConfig = resolveSpy.mock.results[resolveSpy.mock.results.length - 1];
        expect(callResultWithConfig.type).toBe('return');
        expect(callResultWithConfig.value).toBeDefined();
        expect(callResultWithConfig.value.moduleIds).toEqual(['ru.krona.custom']);
        expect(typeof callResultWithConfig.value.handle).toBe('function');

        // Case 2: When MODULES_CONFIG is unset, startApi starts without host (resolveModuleHostFromEnvironment returns undefined)
        delete process.env[MODULES_CONFIG_ENV];
        resolveSpy.mockClear();

        await startApi();
        expect(resolveSpy).toHaveBeenCalled();
        const callResultWithoutConfig = resolveSpy.mock.results[resolveSpy.mock.results.length - 1];
        expect(callResultWithoutConfig.type).toBe('return');
        expect(callResultWithoutConfig.value).toBeUndefined();
      } finally {
        for (const [key, value] of Object.entries(savedEnv)) {
          if (value !== undefined) {
            process.env[key] = value;
          } else {
            delete process.env[key];
          }
        }
        delete process.env[MODULES_CONFIG_ENV];
        listenSpy.mockRestore();
        resolveSpy.mockRestore();
        poolSpy.mockRestore();
      }
    });
  });
});
