import { once } from 'node:events';
import * as fs from 'node:fs';
import type { Server } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';

import {
  createApiServer,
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

function createMockSessionService(permissionsList: string[] = ['custom.read']) {
  return {
    authenticate: vi.fn(async () => ({
      sessionId: '01J00000000000000000000002',
      context: {
        tenantId: assertUlid('01J00000000000000000000000'),
        userId: assertUlid('01J00000000000000000000001'),
        roles: [],
        permissions: permissionsList.map((p) => permission(p)),
        locale: 'en-US',
        requestId: '01J00000000000000000000003',
      },
    })),
    refresh: vi.fn(),
    revoke: vi.fn(),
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

  async function startServer(
    serverOptions?: Parameters<typeof createApiServer>[0],
  ): Promise<{ server: Server; url: string }> {
    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService: createMockSessionService(['custom.read']),
      ...serverOptions,
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Expected TCP server address');
    }
    return { server, url: `http://127.0.0.1:${address.port}` };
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

  describe('createApiServer with MODULES_CONFIG environment', () => {
    it('creates server without host when MODULES_CONFIG is unset (core behavior unchanged)', async () => {
      delete process.env[MODULES_CONFIG_ENV];
      const { url } = await startServer();

      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);
      await expect(healthRes.json()).resolves.toEqual({ status: 'ok' });

      const modRes = await fetch(`${url}/api/v1/custom/endpoint`, {
        headers: { authorization: 'Bearer test' },
      });
      expect(modRes.status).toBe(404);
      await expect(modRes.json()).resolves.toEqual({ status: 'not_found' });
    });

    it('creates server without host when MODULES_CONFIG is empty string', async () => {
      process.env[MODULES_CONFIG_ENV] = '';
      const { url } = await startServer();

      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);

      const modRes = await fetch(`${url}/api/v1/custom/endpoint`, {
        headers: { authorization: 'Bearer test' },
      });
      expect(modRes.status).toBe(404);
      await expect(modRes.json()).resolves.toEqual({ status: 'not_found' });
    });

    it('creates server with host when MODULES_CONFIG provides a valid inline manifest', async () => {
      const manifest = createValidManifest({
        id: 'ru.krona.custom',
        apiPrefix: '/api/v1/custom',
        permissions: ['custom.read'],
        state: 'enabled',
      });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

      const { url } = await startServer();

      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);

      const authRes = await fetch(`${url}/api/v1/custom/endpoint`, {
        headers: { authorization: 'Bearer valid-test' },
      });
      expect(authRes.status).toBe(200);
      await expect(authRes.json()).resolves.toEqual({
        status: 'ok',
        module_id: 'ru.krona.custom',
        rest: '/endpoint',
      });
    });

    it('serves route without /api/v1 prefix normalized when host is configured from env', async () => {
      const manifest = createValidManifest({
        id: 'ru.krona.custom',
        apiPrefix: '/api/v1/custom',
        permissions: ['custom.read'],
        state: 'enabled',
      });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

      const { url } = await startServer();

      const authRes = await fetch(`${url}/custom/endpoint`, {
        headers: { authorization: 'Bearer valid-test' },
      });
      expect(authRes.status).toBe(200);
      await expect(authRes.json()).resolves.toEqual({
        status: 'ok',
        module_id: 'ru.krona.custom',
        rest: '/endpoint',
      });
    });

    it('enforces authentication and authorization for routes served by host from env', async () => {
      const manifest = createValidManifest({
        id: 'ru.krona.custom',
        apiPrefix: '/api/v1/custom',
        permissions: ['custom.read'],
        state: 'enabled',
      });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

      const sessionService = createMockSessionService(['other.permission']);
      const { url } = await startServer({ sessionService });

      const noAuthRes = await fetch(`${url}/api/v1/custom/endpoint`);
      expect(noAuthRes.status).toBe(401);

      // Per FND-API-21, when caller lacks required permission, response is 404 not_found
      // to avoid leaking route existence to unauthorized callers.
      const forbiddenRes = await fetch(`${url}/api/v1/custom/endpoint`, {
        headers: { authorization: 'Bearer valid-test' },
      });
      expect(forbiddenRes.status).toBe(404);
      await expect(forbiddenRes.json()).resolves.toEqual({ status: 'not_found' });
    });

    it('explicit options.moduleHost takes precedence over MODULES_CONFIG environment', async () => {
      const envManifest = createValidManifest({
        id: 'ru.krona.fromenv',
        apiPrefix: '/api/v1/fromenv',
        permissions: ['fromenv.read'],
        state: 'enabled',
      });
      process.env[MODULES_CONFIG_ENV] = JSON.stringify([envManifest]);

      const { createModuleHost } = await import('../src/module-host.js');
      const explicitHostRes = createModuleHost([
        createValidManifest({
          id: 'ru.krona.explicit',
          apiPrefix: '/api/v1/explicit',
          permissions: ['explicit.read'],
          state: 'enabled',
        }),
      ]);
      if (!explicitHostRes.ok) throw explicitHostRes.error;

      const sessionService = createMockSessionService(['explicit.read', 'fromenv.read']);
      const { url } = await startServer({
        sessionService,
        moduleHost: explicitHostRes.value,
      });

      const explicitRes = await fetch(`${url}/api/v1/explicit/endpoint`, {
        headers: { authorization: 'Bearer test' },
      });
      expect(explicitRes.status).toBe(200);
      await expect(explicitRes.json()).resolves.toEqual({
        status: 'ok',
        module_id: 'ru.krona.explicit',
        rest: '/endpoint',
      });

      const envRes = await fetch(`${url}/api/v1/fromenv/endpoint`, {
        headers: { authorization: 'Bearer test' },
      });
      expect(envRes.status).toBe(404);
      await expect(envRes.json()).resolves.toEqual({ status: 'not_found' });
    });

    it('refuses to create server and throws ModuleHostStartupError when MODULES_CONFIG is invalid', () => {
      process.env[MODULES_CONFIG_ENV] = 'not-valid-json-and-not-a-file';
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => {
        createApiServer({
          readinessCheck: async () => ({ postgres: true, redis: true }),
        });
      }).toThrow(ModuleHostStartupError);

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
  });
});
