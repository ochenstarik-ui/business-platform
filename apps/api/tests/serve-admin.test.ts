import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { isBuiltinRoute } from '../src/server.js';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDirectory = resolve(apiDirectory, '../..');
const caddyfilePath = resolve(apiDirectory, 'Caddyfile');
const dockerfilePath = resolve(apiDirectory, 'Dockerfile');
const composePath = resolve(apiDirectory, 'docker-compose.yml');
const dockerignorePath = resolve(rootDirectory, '.dockerignore');
const adminViteConfigPath = resolve(rootDirectory, 'apps/admin/vite.config.ts');

function runCaddyValidate(filePath: string): { success: boolean; output: string } {
  try {
    const res = execSync(`caddy validate --config "${filePath}"`, {
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 10000,
    });
    return { success: true, output: res };
  } catch (err: unknown) {
    const error = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    const errOutput = error.stderr || error.stdout || error.message || '';
    if (error.status !== 127 && !errOutput.includes('not found')) {
      return { success: false, output: errOutput };
    }
  }

  try {
    const absPath = resolve(filePath);
    const res = execSync(
      `docker run --rm -v "${absPath}":/etc/caddy/Caddyfile:ro caddy:2.10-alpine caddy validate --config /etc/caddy/Caddyfile`,
      {
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 15000,
      },
    );
    return { success: true, output: res };
  } catch (err: unknown) {
    const error = err as { stdout?: string; stderr?: string; message?: string };
    return { success: false, output: error.stderr || error.stdout || error.message || '' };
  }
}

function runCaddyAdapt(filePath: string): { success: boolean; output: string } {
  try {
    const res = execSync(`caddy adapt --config "${filePath}"`, {
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 10000,
    });
    return { success: true, output: res };
  } catch (err: unknown) {
    const error = err as { status?: number; stdout?: string; stderr?: string; message?: string };
    const errOutput = error.stderr || error.stdout || error.message || '';
    if (error.status !== 127 && !errOutput.includes('not found')) {
      return { success: false, output: errOutput };
    }
  }

  try {
    const absPath = resolve(filePath);
    const res = execSync(
      `docker run --rm -v "${absPath}":/etc/caddy/Caddyfile:ro caddy:2.10-alpine caddy adapt --config /etc/caddy/Caddyfile`,
      {
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 15000,
      },
    );
    return { success: true, output: res };
  } catch (err: unknown) {
    const error = err as { stdout?: string; stderr?: string; message?: string };
    return { success: false, output: error.stderr || error.stdout || error.message || '' };
  }
}

function parseCaddyApiPaths(caddyContent: string): string[] {
  const match = caddyContent.match(/@api\s+path\s+([^\n\r]+)/);
  if (!match || !match[1]) {
    return [];
  }
  return match[1].trim().split(/\s+/);
}

function matchesCaddyPath(pattern: string, requestPath: string): boolean {
  if (pattern.endsWith('/*')) {
    const prefix = pattern.slice(0, -1); // e.g. "/sessions/"
    return requestPath.startsWith(prefix);
  }
  return requestPath === pattern;
}

function hasWorkingCommand(command: string): boolean {
  try {
    execSync(`${command} --version`, { stdio: 'ignore', timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

// Caddy и Docker есть не везде: на раннере CI их нет вовсе. Проверки, которым они
// нужны, пропускаются с явным сообщением, а не краснеют — отказ там никому не помогает.
// Всё, что читает содержимое файлов, выполняется всегда.
const caddyAvailable = hasWorkingCommand('caddy') || hasWorkingCommand('docker');
const dockerAvailable = hasWorkingCommand('docker');

if (!caddyAvailable) {
  console.warn('serve-admin: проверки конфигурации Caddy пропущены — нет ни caddy, ни docker');
}
if (!dockerAvailable) {
  console.warn('serve-admin: проверка сборки образа пропущена — docker недоступен');
}

describe('FND-API-27: Serve Admin SPA & API reverse proxy configuration', () => {
  describe.skipIf(!caddyAvailable)('Caddy configuration validation', () => {
    it('is accepted by Caddy without syntax or configuration errors (caddy validate)', async () => {
      const result = runCaddyValidate(caddyfilePath);
      expect(result.success, `Caddy validation failed with output: ${result.output}`).toBe(true);
      expect(result.output.toLowerCase()).toContain('valid configuration');
    });
  });

  describe('API route matching and proxying', () => {
    it('covers required API routes with an explicit list rather than a catch-all', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');
      const apiPaths = parseCaddyApiPaths(caddyContent);

      expect(apiPaths.length, 'Should have explicit list of API paths').toBeGreaterThan(0);

      // Must not use broad wildcards or regex catch-alls in API matcher
      expect(apiPaths).not.toContain('*');
      expect(apiPaths).not.toContain('/*');
      expect(caddyContent).not.toMatch(/@api\s+path_regexp/);

      const requiredPrefixes = [
        '/sessions',
        '/contacts',
        '/companies',
        '/orders',
        '/dashboard',
        '/history',
        '/context',
        '/health',
        '/ready',
        '/api/v1',
      ];

      for (const prefix of requiredPrefixes) {
        const hasExact = apiPaths.includes(prefix);
        const hasSubpath = apiPaths.includes(`${prefix}/*`);
        expect(
          hasExact && hasSubpath,
          `API path matcher must explicitly cover both '${prefix}' and '${prefix}/*'`,
        ).toBe(true);
      }
    });

    it('routes API requests to api:3000', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');
      expect(caddyContent).toMatch(/handle\s+@api\s*\{[^}]*reverse_proxy\s+api:3000[^}]*\}/s);
    });

    it('does not classify admin SPA or unknown routes as API', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');
      const apiPaths = parseCaddyApiPaths(caddyContent);

      const nonApiRoutes = [
        '/',
        '/admin',
        '/admin/orders',
        '/login',
        '/settings',
        '/profile',
        '/users',
        '/dashboard-view',
        '/assets/index.js',
        '/assets/styles.css',
        '/favicon.ico',
        '/some/unknown/client/route',
      ];

      for (const route of nonApiRoutes) {
        const matched = apiPaths.some((pattern) => matchesCaddyPath(pattern, route));
        expect(matched, `Route '${route}' should NOT match @api path patterns`).toBe(false);
      }
    });
  });

  describe('Admin SPA static file serving and fallback', () => {
    it('serves admin static files and does not use a 501 Not Implemented stub', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');

      // Stub must be removed
      expect(caddyContent).not.toContain('Не реализовано');
      expect(caddyContent).not.toMatch(/respond\s+"[^"]*"\s+501/);

      // Must configure static file server
      expect(caddyContent).toMatch(/file_server/);

      // Must configure web root
      expect(caddyContent).toMatch(/root\s+\*\s+\S+/);
    });

    it('implements SPA fallback to index.html for unknown client-side routes', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');

      // Must rewrite or fallback unknown paths to /index.html (e.g. try_files {path} /index.html)
      expect(caddyContent).toMatch(/try_files\s+.*?\/index\.html/);
    });

    it.skipIf(!caddyAvailable)(
      'adapts to valid Caddy JSON with file_server and SPA rewrite in fallback route',
      async () => {
        const result = runCaddyAdapt(caddyfilePath);
        expect(result.success, `Caddy adapt failed: ${result.output}`).toBe(true);

        const adapted = JSON.parse(result.output) as {
          apps?: {
            http?: {
              servers?: Record<
                string,
                {
                  routes?: Array<{
                    group?: string;
                    handle?: Array<{ handler?: string; root?: string }>;
                    match?: Array<{ file?: { try_files?: string[] } }>;
                  }>;
                }
              >;
            };
          };
        };

        expect(adapted.apps?.http?.servers).toBeDefined();
        const servers = Object.values(adapted.apps?.http?.servers || {});
        expect(servers.length).toBeGreaterThan(0);

        // Check each configured server has try_files and file_server
        for (const server of servers) {
          const routes = server.routes || [];
          const serialized = JSON.stringify(routes);

          expect(serialized).toContain('file_server');
          expect(serialized).toContain('/index.html');
          expect(serialized).not.toContain('Не реализовано');
        }
      },
    );
  });

  describe('Dockerfile multi-stage build for admin static assets', () => {
    it('includes a build step for apps/admin', async () => {
      const dockerfileContent = await readFile(dockerfilePath, 'utf8');

      expect(dockerfileContent).toMatch(
        /npm\s+(?:--prefix\s+apps\/admin\s+run\s+build|run\s+build\s+--prefix\s+apps\/admin)|vite\s+build/,
      );
    });

    it('copies both apps/api/dist and admin static files into the final image', async () => {
      const dockerfileContent = await readFile(dockerfilePath, 'utf8');

      // Final stage must copy API dist
      expect(dockerfileContent).toMatch(/COPY\s+--from=build\s+\S*apps\/api\/dist/);

      // Final stage must copy admin build / dist
      expect(dockerfileContent).toMatch(/COPY\s+--from=build\s+\S*apps\/admin\/dist/);
    });
  });

  describe('docker-compose.yml configuration for Caddy static file access', () => {
    it('configures Caddy service with access to admin static files and API proxying', async () => {
      const composeContent = await readFile(composePath, 'utf8');

      expect(composeContent).toMatch(/caddy:/);
      expect(composeContent).toMatch(/api:/);
      expect(composeContent).toMatch(/Caddyfile/);

      // Caddy must have access to admin static files
      expect(composeContent).toMatch(/admin/);
    });
  });

  describe('.dockerignore configuration', () => {
    it('defines root .dockerignore excluding build artifacts, host node_modules, and git metadata', async () => {
      expect(
        existsSync(dockerignorePath),
        'Root .dockerignore must exist to prevent host node_modules/dist leakage into build context',
      ).toBe(true);

      const content = await readFile(dockerignorePath, 'utf8');
      const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'));

      const hasNodeModules = lines.some((l) => l === 'node_modules' || l.includes('node_modules'));
      const hasGit = lines.some((l) => l === '.git' || l.includes('.git'));
      const hasDist = lines.some((l) => l === 'dist' || l.includes('dist'));
      const hasDocker = lines.some((l) => l === '.docker' || l.includes('.docker'));

      expect(hasNodeModules, '.dockerignore must ignore node_modules').toBe(true);
      expect(hasGit, '.dockerignore must ignore .git').toBe(true);
      expect(hasDist, '.dockerignore must ignore dist').toBe(true);
      expect(hasDocker, '.dockerignore must ignore .docker').toBe(true);
    });
  });

  describe.skipIf(!dockerAvailable)('Docker image build and artifacts verification', () => {
    it('builds the Docker image from a clean context and ensures both apps/api/dist and admin static files are present in the final image', () => {
      const tmpDir = mkdtempSync(join(tmpdir(), 'krona-docker-clean-'));
      try {
        execSync(`git archive HEAD | tar -x -C "${tmpDir}"`, {
          cwd: rootDirectory,
          stdio: 'pipe',
        });

        try {
          const diff = execSync('git diff HEAD', {
            cwd: rootDirectory,
            encoding: 'buffer',
          });
          if (diff && diff.length > 0) {
            execSync(`git -C "${tmpDir}" apply`, {
              input: diff,
              stdio: ['pipe', 'pipe', 'pipe'],
            });
          }
        } catch {
          // Ignore diff apply errors if working directory is clean
        }

        execSync('docker build -f apps/api/Dockerfile -t krona-api:test .', {
          cwd: tmpDir,
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 120000,
        });
      } catch (err: unknown) {
        const error = err as { stdout?: string; stderr?: string; message?: string };
        const details = error.stderr || error.stdout || error.message || '';
        expect.fail(`Docker clean build failed with error:\n${details}`);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }

      const lsApi = execSync('docker run --rm krona-api:test ls /workspace/apps/api/dist', {
        encoding: 'utf8',
      });
      expect(lsApi.trim().length).toBeGreaterThan(0);

      const lsAdmin = execSync('docker run --rm krona-api:test ls /workspace/apps/admin/dist', {
        encoding: 'utf8',
      });
      expect(lsAdmin.trim().length).toBeGreaterThan(0);
    }, 150000);
  });
});

describe('FND-API-34: Stale static and sourcemaps leakage prevention', () => {
  describe('Admin client build and sourcemaps configuration', () => {
    it('disables sourcemaps in apps/admin/vite.config.ts so TypeScript source maps are not exposed', async () => {
      const viteConfig = await readFile(adminViteConfigPath, 'utf8');
      expect(viteConfig).toMatch(/sourcemap\s*:\s*false/);
      expect(viteConfig).not.toMatch(/sourcemap\s*:\s*true/);
    });
  });

  describe('docker-compose stack without stale static volume override', () => {
    it('eliminates the admin-static volume and does not mount a volume over Caddy web root', async () => {
      const composeContent = await readFile(composePath, 'utf8');

      // Top-level volumes section must not declare admin-static
      expect(composeContent).not.toMatch(/^\s*admin-static\s*:/m);
      expect(composeContent).not.toContain('admin-static:');

      // Neither caddy nor api service mounts an admin-static volume or mounts over /srv
      expect(composeContent).not.toMatch(/:\s*\/srv(?::[a-z]+)?$/m);
      expect(composeContent).not.toContain('/workspace/apps/admin/dist');
    });

    it('configures Caddy service to take static assets directly from image build rather than volume seeding', async () => {
      const composeContent = await readFile(composePath, 'utf8');

      // Caddy service should use image build targeting caddy stage
      expect(composeContent).toMatch(/caddy:\s*[\s\S]*?build:\s*[\s\S]*?dockerfile:\s*apps\/api\/Dockerfile/);
      expect(composeContent).toMatch(/target:\s*caddy/);
    });
  });

  describe('Dockerfile multi-stage target for Caddy with bundled static', () => {
    it('defines a dedicated caddy stage copying built admin dist into /srv', async () => {
      const dockerfileContent = await readFile(dockerfilePath, 'utf8');

      // Dockerfile must define a caddy stage
      expect(dockerfileContent).toMatch(/FROM\s+caddy:\S+\s+AS\s+caddy/i);
      // It must copy admin dist to /srv
      expect(dockerfileContent).toMatch(/COPY\s+--from=build\s+\S*apps\/admin\/dist\s+\/srv/);
      // It must copy Caddyfile
      expect(dockerfileContent).toMatch(/COPY\s+apps\/api\/Caddyfile\s+\/etc\/caddy\/Caddyfile/);
    });
  });

  describe.skipIf(!dockerAvailable)('Docker image verification for Caddy and sourcemaps', () => {
    it('builds Caddy target and verifies /srv contains index.html and no .map files are present', () => {
      const tmpDir = mkdtempSync(join(tmpdir(), 'krona-docker-caddy-'));
      try {
        execSync(`git archive HEAD | tar -x -C "${tmpDir}"`, {
          cwd: rootDirectory,
          stdio: 'pipe',
        });

        try {
          const diff = execSync('git diff HEAD', {
            cwd: rootDirectory,
            encoding: 'buffer',
          });
          if (diff && diff.length > 0) {
            execSync(`git -C "${tmpDir}" apply`, {
              input: diff,
              stdio: ['pipe', 'pipe', 'pipe'],
            });
          }
        } catch {
          // Ignore diff apply errors
        }

        execSync('docker build -f apps/api/Dockerfile --target caddy -t krona-caddy:test .', {
          cwd: tmpDir,
          encoding: 'utf8',
          stdio: 'pipe',
          timeout: 120000,
        });
      } catch (err: unknown) {
        const error = err as { stdout?: string; stderr?: string; message?: string };
        const details = error.stderr || error.stdout || error.message || '';
        expect.fail(`Docker caddy target build failed with error:\n${details}`);
      } finally {
        rmSync(tmpDir, { recursive: true, force: true });
      }

      const lsSrv = execSync('docker run --rm krona-caddy:test ls /srv', {
        encoding: 'utf8',
      });
      expect(lsSrv).toContain('index.html');
      expect(lsSrv).toContain('assets');

      // Verify no sourcemap (.map) files exist anywhere in /srv of the Caddy image
      const findMaps = execSync('docker run --rm krona-caddy:test find /srv -name "*.map"', {
        encoding: 'utf8',
      });
      expect(findMaps.trim(), 'Found sourcemap (*.map) files in Caddy image /srv').toBe('');
    }, 150000);
  });
});


describe('FND-API-36: Caddy @api and isBuiltinRoute stay in sync', () => {
  const MODULE_API_ROOT = '/api/v1';

  /** Candidate roots to probe through isBuiltinRoute (known builtins + negatives). */
  const CANDIDATE_ROOTS = [
    '/health',
    '/ready',
    '/dashboard',
    '/context',
    '/sessions',
    '/contacts',
    '/companies',
    '/orders',
    '/history',
    '/export',
    '/admin',
    '/login',
    '/api',
    '/api/v1',
    '/users',
    '/settings',
  ] as const;

  function rootFromPattern(pattern: string): string {
    return pattern.endsWith('/*') ? pattern.slice(0, -2) : pattern;
  }

  function isKnownByBuiltin(root: string): boolean {
    return isBuiltinRoute(root) || isBuiltinRoute(`${root}/x`);
  }

  function collectProbeRoots(apiPaths: string[]): string[] {
    const roots = new Set<string>(CANDIDATE_ROOTS);
    for (const pattern of apiPaths) {
      const root = rootFromPattern(pattern);
      if (root !== MODULE_API_ROOT) {
        roots.add(root);
      }
    }
    return [...roots].sort();
  }

  function collectBuiltinRoots(apiPaths: string[]): string[] {
    return collectProbeRoots(apiPaths).filter((root) => isKnownByBuiltin(root));
  }

  it('every root accepted by isBuiltinRoute is covered by Caddy as exact path and path/*', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const apiPaths = parseCaddyApiPaths(caddyContent);
    const builtinRoots = collectBuiltinRoots(apiPaths);

    expect(builtinRoots.length, 'expected at least one builtin root from probing').toBeGreaterThan(0);

    for (const root of builtinRoots) {
      expect(
        apiPaths.includes(root),
        `Caddy @api is missing exact path '${root}' which isBuiltinRoute accepts`,
      ).toBe(true);
      expect(
        apiPaths.includes(`${root}/*`),
        `Caddy @api is missing path '${root}/*' which isBuiltinRoute accepts`,
      ).toBe(true);
    }
  });

  it('every Caddy @api path except /api/v1 corresponds to something isBuiltinRoute knows', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const apiPaths = parseCaddyApiPaths(caddyContent);

    expect(apiPaths.length, 'Caddy @api path list must not be empty').toBeGreaterThan(0);

    for (const pattern of apiPaths) {
      const root = rootFromPattern(pattern);
      if (root === MODULE_API_ROOT) {
        continue;
      }
      expect(
        isKnownByBuiltin(root),
        `Caddy @api lists '${pattern}' but isBuiltinRoute does not know '${root}' (missing on isBuiltinRoute side)`,
      ).toBe(true);
    }
  });
});
