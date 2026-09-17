import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rootDirectory = resolve(apiDirectory, '../..');
const apiSrcDirectory = resolve(apiDirectory, 'src');
const prepareRuntimePath = resolve(apiDirectory, 'scripts/prepare-runtime.sh');
const configRuntimePkgPath = resolve(apiDirectory, 'config-runtime-package.json');
const tsconfigConfigDockerPath = resolve(apiDirectory, 'tsconfig.config-docker.json');
const manualCopyJsPath = resolve(apiDirectory, 'scripts/config-runtime-index.js');
const manualCopyDtsPath = resolve(apiDirectory, 'scripts/config-runtime-index.d.ts');

function hasWorkingCommand(command: string): boolean {
  try {
    execSync(`${command} --version`, { stdio: 'ignore', timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

const dockerAvailable = hasWorkingCommand('docker');

async function getAllSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')))
    .map((entry) => resolve(entry.parentPath || dir, entry.name));
}

describe('FND-API-64: Server entry point for @krona/config in apps/api', () => {
  describe('Requirement 1 & Criterion 2: No bare @krona/config imports in apps/api/src', () => {
    it('searches for bare @krona/config imports without /server in apps/api/src and finds zero', async () => {
      const sourceFiles = await getAllSourceFiles(apiSrcDirectory);
      expect(sourceFiles.length).toBeGreaterThan(0);

      const bareImportRegex = /(?:from\s+['"]@krona\/config['"]|require\(['"]@krona\/config['"]\))/;
      const violations: string[] = [];

      for (const filePath of sourceFiles) {
        const content = await readFile(filePath, 'utf8');
        if (bareImportRegex.test(content)) {
          violations.push(filePath.replace(rootDirectory, ''));
        }
      }

      expect(
        violations,
        `Found bare @krona/config imports without /server in: ${violations.join(', ')}`,
      ).toEqual([]);
    });

    it('module-settings.ts imports specifically from @krona/config/server', async () => {
      const moduleSettingsPath = resolve(apiSrcDirectory, 'module-settings.ts');
      const content = await readFile(moduleSettingsPath, 'utf8');

      expect(content).toMatch(/from\s+['"]@krona\/config\/server['"]/);
      expect(content).not.toMatch(/from\s+['"]@krona\/config['"]/);
    });
  });

  describe('Requirement 3 & Criterion 3: Elimination of manual copy files', () => {
    it('ensures manual copy files are removed from apps/api/scripts', () => {
      expect(existsSync(manualCopyJsPath), 'apps/api/scripts/config-runtime-index.js must be removed').toBe(false);
      expect(existsSync(manualCopyDtsPath), 'apps/api/scripts/config-runtime-index.d.ts must be removed').toBe(false);
    });

    it('ensures prepare-runtime.sh does not copy manual config runtime index files', async () => {
      const scriptContent = await readFile(prepareRuntimePath, 'utf8');

      expect(scriptContent).not.toContain('config-runtime-index.js');
      expect(scriptContent).not.toContain('config-runtime-index.d.ts');
    });
  });

  describe('Requirement 2 & Criterion 4: tsconfig.config-docker compiles server entry without React theme', () => {
    it('configures tsconfig.config-docker.json with outDir and excludes React theme', async () => {
      const content = await readFile(tsconfigConfigDockerPath, 'utf8');
      const parsed = JSON.parse(content) as {
        compilerOptions?: {
          declaration?: boolean;
          outDir?: string;
          rootDir?: string;
        };
        include?: string[];
        exclude?: string[];
      };

      expect(parsed.compilerOptions?.declaration).toBe(true);
      expect(parsed.compilerOptions?.outDir).toBe('./.docker/config/dist');

      // Theme with React must be excluded
      const excludes = parsed.exclude || [];
      const excludesTheme = excludes.some((p) => p.includes('theme'));
      expect(excludesTheme, 'tsconfig.config-docker.json must exclude theme files containing React').toBe(true);

      // Main index files containing ThemeProvider / React must be excluded
      const excludesIndex = excludes.some((p) => p.includes('index.ts'));
      expect(excludesIndex, 'tsconfig.config-docker.json must exclude main index.ts').toBe(true);
    });
  });

  describe('Requirement 4 & Criterion 4: config-runtime-package.json exports ./server', () => {
    it('configures ./server export in config-runtime-package.json pointing to dist/server.js', async () => {
      const content = await readFile(configRuntimePkgPath, 'utf8');
      const parsed = JSON.parse(content) as {
        name?: string;
        type?: string;
        main?: string;
        exports?: Record<string, string>;
      };

      expect(parsed.name).toBe('@krona/config');
      expect(parsed.type).toBe('module');
      expect(parsed.exports, 'config-runtime-package.json must declare exports').toBeDefined();
      expect(
        parsed.exports?.['./server'],
        'config-runtime-package.json must export ./server pointing to ./dist/server.js',
      ).toBe('./dist/server.js');
    });
  });

  describe.skipIf(!dockerAvailable)('Requirement 5: Docker container runtime validation', () => {
    it('verifies @krona/config/server is importable in krona-api:test container without React dependency', () => {
      const checkImport = execSync(
        'docker run --rm --workdir /workspace/apps/api krona-api:test node --input-type=module -e "import * as cfg from \'@krona/config/server\'; if (typeof cfg.KRONA_CONFIG_VERSION !== \'string\') process.exit(1); console.log(\'OK\');"',
        { encoding: 'utf8' },
      );
      expect(checkImport.trim()).toBe('OK');
    });
  });
});
