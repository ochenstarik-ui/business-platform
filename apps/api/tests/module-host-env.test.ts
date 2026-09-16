import * as fs from 'node:fs';
import type { Server } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MODULES_CONFIG_ENV,
  MODULES_FILE_ENV,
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

describe('Module host environment configuration (FND-API-31 & FND-API-35)', () => {
  const servers: Server[] = [];
  let tempDirs: string[] = [];
  const originalEnvConfig = process.env[MODULES_CONFIG_ENV];
  const originalEnvFile = process.env[MODULES_FILE_ENV];

  beforeEach(() => {
    delete process.env[MODULES_CONFIG_ENV];
    delete process.env[MODULES_FILE_ENV];
  });

  afterEach(async () => {
    if (originalEnvConfig !== undefined) {
      process.env[MODULES_CONFIG_ENV] = originalEnvConfig;
    } else {
      delete process.env[MODULES_CONFIG_ENV];
    }

    if (originalEnvFile !== undefined) {
      process.env[MODULES_FILE_ENV] = originalEnvFile;
    } else {
      delete process.env[MODULES_FILE_ENV];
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

  function createTempConfigFile(content: string, fileName = 'modules.json'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krona-mod-test-'));
    tempDirs.push(dir);
    const filePath = path.join(dir, fileName);
    fs.writeFileSync(filePath, content, 'utf-8');
    return filePath;
  }

  describe('Constants MODULES_CONFIG_ENV and MODULES_FILE_ENV', () => {
    it('defines MODULES_CONFIG as environment variable name', () => {
      expect(MODULES_CONFIG_ENV).toBe('MODULES_CONFIG');
    });

    it('defines MODULES_FILE as environment variable name', () => {
      expect(MODULES_FILE_ENV).toBe('MODULES_FILE');
    });
  });

  describe('resolveModuleHostFromEnvironment', () => {
    describe('Default behavior and empty/whitespace handling', () => {
      it('returns undefined when environment variables are unset', () => {
        delete process.env[MODULES_CONFIG_ENV];
        delete process.env[MODULES_FILE_ENV];
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when options.env has neither MODULES_CONFIG nor MODULES_FILE', () => {
        const host = resolveModuleHostFromEnvironment({ env: {} });
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG is empty string and MODULES_FILE is unset', () => {
        process.env[MODULES_CONFIG_ENV] = '';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG contains only whitespace and MODULES_FILE is unset', () => {
        process.env[MODULES_CONFIG_ENV] = '   \t\n  ';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG is unset and MODULES_FILE is empty string', () => {
        process.env[MODULES_FILE_ENV] = '';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG is unset and MODULES_FILE contains only whitespace', () => {
        process.env[MODULES_FILE_ENV] = '   \t\r\n  ';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when both MODULES_CONFIG and MODULES_FILE are empty strings', () => {
        process.env[MODULES_CONFIG_ENV] = '';
        process.env[MODULES_FILE_ENV] = '';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when both MODULES_CONFIG and MODULES_FILE contain only whitespace', () => {
        process.env[MODULES_CONFIG_ENV] = '   ';
        process.env[MODULES_FILE_ENV] = '\t  \n';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG is an empty array string []', () => {
        process.env[MODULES_CONFIG_ENV] = '[]';
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_CONFIG points to an empty file', () => {
        const filePath = createTempConfigFile('');
        process.env[MODULES_CONFIG_ENV] = filePath;
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });

      it('returns undefined when MODULES_FILE points to an empty file', () => {
        const filePath = createTempConfigFile('');
        process.env[MODULES_FILE_ENV] = filePath;
        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeUndefined();
      });
    });

    describe('Fallback from empty or whitespace MODULES_CONFIG to MODULES_FILE (FND-API-35)', () => {
      it('creates ModuleHost from MODULES_FILE when MODULES_CONFIG is empty string', () => {
        const manifest = createValidManifest({ id: 'ru.krona.fromfile' });
        const filePath = createTempConfigFile(JSON.stringify([manifest]));
        process.env[MODULES_CONFIG_ENV] = '';
        process.env[MODULES_FILE_ENV] = filePath;

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.fromfile']);
      });

      it('creates ModuleHost from MODULES_FILE when MODULES_CONFIG contains only whitespace', () => {
        const manifest = createValidManifest({ id: 'ru.krona.fromfilews' });
        const filePath = createTempConfigFile(JSON.stringify([manifest]));
        process.env[MODULES_CONFIG_ENV] = '   \t\n  ';
        process.env[MODULES_FILE_ENV] = filePath;

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.fromfilews']);
      });

      it('creates ModuleHost from MODULES_FILE via options.env when MODULES_CONFIG is empty string', () => {
        const manifest = createValidManifest({ id: 'ru.krona.customenvfile' });
        const filePath = createTempConfigFile(JSON.stringify([manifest]));

        const host = resolveModuleHostFromEnvironment({
          env: {
            [MODULES_CONFIG_ENV]: '',
            [MODULES_FILE_ENV]: filePath,
          },
        });
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.customenvfile']);
      });

      it('creates ModuleHost from MODULES_FILE via options.env when MODULES_CONFIG is whitespace', () => {
        const manifest = createValidManifest({ id: 'ru.krona.customenvws' });
        const filePath = createTempConfigFile(JSON.stringify([manifest]));

        const host = resolveModuleHostFromEnvironment({
          env: {
            [MODULES_CONFIG_ENV]: ' \r\n ',
            [MODULES_FILE_ENV]: filePath,
          },
        });
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.customenvws']);
      });
    });

    describe('Priority rule: MODULES_CONFIG takes precedence over MODULES_FILE when both are substantive', () => {
      it('uses MODULES_CONFIG inline JSON over MODULES_FILE file when both are specified', () => {
        const configManifest = createValidManifest({ id: 'ru.krona.configwin' });
        const fileManifest = createValidManifest({ id: 'ru.krona.filelose' });
        const filePath = createTempConfigFile(JSON.stringify([fileManifest]));

        process.env[MODULES_CONFIG_ENV] = JSON.stringify([configManifest]);
        process.env[MODULES_FILE_ENV] = filePath;

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.configwin']);
      });

      it('uses MODULES_CONFIG file path over MODULES_FILE file path when both are specified', () => {
        const configManifest = createValidManifest({ id: 'ru.krona.configfilewin' });
        const fileManifest = createValidManifest({ id: 'ru.krona.filefilelose' });
        const configPath = createTempConfigFile(JSON.stringify([configManifest]), 'config.json');
        const filePath = createTempConfigFile(JSON.stringify([fileManifest]), 'file.json');

        process.env[MODULES_CONFIG_ENV] = configPath;
        process.env[MODULES_FILE_ENV] = filePath;

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.configfilewin']);
      });

      it('uses MODULES_CONFIG over MODULES_FILE in custom options.env object', () => {
        const configManifest = createValidManifest({ id: 'ru.krona.optconfig' });
        const fileManifest = createValidManifest({ id: 'ru.krona.optfile' });
        const filePath = createTempConfigFile(JSON.stringify([fileManifest]));

        const host = resolveModuleHostFromEnvironment({
          env: {
            [MODULES_CONFIG_ENV]: JSON.stringify([configManifest]),
            [MODULES_FILE_ENV]: filePath,
          },
        });
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.optconfig']);
      });
    });

    describe('Relative path rejection rule (absolute path required, no process.cwd dependency)', () => {
      it('rejects relative path in MODULES_FILE without leading slash', () => {
        process.env[MODULES_FILE_ENV] = 'config/modules.json';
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

      it('rejects relative path in MODULES_FILE with ./ prefix', () => {
        process.env[MODULES_FILE_ENV] = './modules.json';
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

      it('rejects relative path in MODULES_FILE with ../ prefix', () => {
        process.env[MODULES_FILE_ENV] = '../modules.json';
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

      it('rejects relative path in MODULES_CONFIG when it looks like a path', () => {
        process.env[MODULES_CONFIG_ENV] = 'modules.json';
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

      it('rejects relative path even if the file exists in process.cwd() (no cwd dependency)', () => {
        const cwdFile = path.join(process.cwd(), 'temporary-test-relative-manifest.json');
        try {
          fs.writeFileSync(cwdFile, JSON.stringify([createValidManifest()]), 'utf-8');
          process.env[MODULES_FILE_ENV] = 'temporary-test-relative-manifest.json';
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
        } finally {
          try {
            fs.unlinkSync(cwdFile);
          } catch {
            // ignore cleanup
          }
        }
      });
    });

    describe('Valid configuration loading and multiple modules', () => {
      it('creates ModuleHost from inline JSON array with a single valid manifest in MODULES_CONFIG', () => {
        const manifest = createValidManifest({ id: 'ru.krona.custom' });
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([manifest]);

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.custom']);
      });

      it('creates ModuleHost from absolute file path in MODULES_CONFIG', () => {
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
        process.env[MODULES_FILE_ENV] = filePath;

        const host = resolveModuleHostFromEnvironment();
        expect(host).toBeDefined();
        expect(host?.moduleIds).toEqual(['ru.krona.fromfile']);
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
    });

    describe('Negative checks and exact field/reason verification', () => {
      it('throws ModuleHostStartupError when inline JSON in MODULES_CONFIG is malformed syntax', () => {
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

      it('throws ModuleHostStartupError when absolute path points to a non-existent file', () => {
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

      it('throws ModuleHostStartupError when MODULES_FILE points to a non-existent file', () => {
        process.env[MODULES_FILE_ENV] = '/tmp/non-existent-modules-file-path.json';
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

      it('throws ModuleHostStartupError when MODULES_FILE contains invalid JSON', () => {
        const filePath = createTempConfigFile('{ invalid file json');
        process.env[MODULES_FILE_ENV] = filePath;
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

      it('throws ModuleHostStartupError with exact field and reason when JSON content is an object rather than an array', () => {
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
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('manifests');
        expect(cause?.details?.reason).toBe('invalid_type');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest is missing required name', () => {
        const badManifest = createValidManifest();
        delete badManifest.name;
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([badManifest]);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        let thrown: unknown;
        try {
          resolveModuleHostFromEnvironment();
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ModuleHostStartupError);
        expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('name');
        expect(cause?.details?.reason).toBe('required');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest is missing required dependencies', () => {
        const badManifest = createValidManifest();
        delete badManifest.dependencies;
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([badManifest]);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        let thrown: unknown;
        try {
          resolveModuleHostFromEnvironment();
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ModuleHostStartupError);
        expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('dependencies');
        expect(cause?.details?.reason).toBe('required');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest is missing required permissions', () => {
        const badManifest = createValidManifest();
        delete badManifest.permissions;
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([badManifest]);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        let thrown: unknown;
        try {
          resolveModuleHostFromEnvironment();
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ModuleHostStartupError);
        expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('permissions');
        expect(cause?.details?.reason).toBe('required');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest has invalid id format', () => {
        const badManifest = createValidManifest({ id: 'bad_not_reverse_dns' });
        process.env[MODULES_CONFIG_ENV] = JSON.stringify([badManifest]);
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        let thrown: unknown;
        try {
          resolveModuleHostFromEnvironment();
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ModuleHostStartupError);
        expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('id');
        expect(cause?.details?.reason).toBe('invalid_id');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest has invalid state value', () => {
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
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('state');
        expect(cause?.details?.reason).toBe('invalid_state');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when manifest array contains duplicates', () => {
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
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('id');
        expect(cause?.details?.reason).toBe('duplicate_module_id');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });

      it('throws ModuleHostStartupError with exact field and reason when MODULES_FILE contains manifest with invalid state', () => {
        const badManifest = createValidManifest({ state: 'corrupted_state' });
        const filePath = createTempConfigFile(JSON.stringify([badManifest]));
        process.env[MODULES_FILE_ENV] = filePath;
        const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        let thrown: unknown;
        try {
          resolveModuleHostFromEnvironment();
        } catch (err) {
          thrown = err;
        }

        expect(thrown).toBeInstanceOf(ModuleHostStartupError);
        expect((thrown as ModuleHostStartupError).code).toBe('MODULE_HOST_STARTUP_ERROR');
        const cause = (thrown as ModuleHostStartupError).cause as { details?: { field?: string; reason?: string } };
        expect(cause?.details?.field).toBe('state');
        expect(cause?.details?.reason).toBe('invalid_state');
        expect(consoleErrorSpy).toHaveBeenCalled();
      });
    });
  });

  describe('startApi startup lifecycle', () => {
    it('fails startup and logs when MODULES_CONFIG is invalid JSON', async () => {
      process.env[MODULES_CONFIG_ENV] = '{ broken config';
      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
        MFA_SECRET_ENCRYPTION_KEY: '01234567890123456789012345678901',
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

    it('fails startup and logs when MODULES_CONFIG is an invalid relative path', async () => {
      process.env[MODULES_CONFIG_ENV] = './relative/modules.json';
      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
        MFA_SECRET_ENCRYPTION_KEY: '01234567890123456789012345678901',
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

    it('fails startup and logs when MODULES_CONFIG is empty and MODULES_FILE is an invalid relative path', async () => {
      process.env[MODULES_CONFIG_ENV] = '';
      process.env[MODULES_FILE_ENV] = './relative/modules.json';
      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
        MFA_SECRET_ENCRYPTION_KEY: '01234567890123456789012345678901',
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
        MFA_SECRET_ENCRYPTION_KEY: '01234567890123456789012345678901',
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

        // Case 2: When MODULES_CONFIG is empty string and MODULES_FILE is provided, startApi resolves from MODULES_FILE
        const fileManifest = createValidManifest({ id: 'ru.krona.fromfilelifecycle' });
        const filePath = createTempConfigFile(JSON.stringify([fileManifest]));
        process.env[MODULES_CONFIG_ENV] = '';
        process.env[MODULES_FILE_ENV] = filePath;
        resolveSpy.mockClear();

        await startApi();
        expect(resolveSpy).toHaveBeenCalled();
        const callResultWithFile = resolveSpy.mock.results[resolveSpy.mock.results.length - 1];
        expect(callResultWithFile.type).toBe('return');
        expect(callResultWithFile.value).toBeDefined();
        expect(callResultWithFile.value.moduleIds).toEqual(['ru.krona.fromfilelifecycle']);

        // Case 3: When both are unset, startApi starts without host (resolveModuleHostFromEnvironment returns undefined)
        delete process.env[MODULES_CONFIG_ENV];
        delete process.env[MODULES_FILE_ENV];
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
        delete process.env[MODULES_FILE_ENV];
        listenSpy.mockRestore();
        resolveSpy.mockRestore();
        poolSpy.mockRestore();
      }
    });
  });
});
