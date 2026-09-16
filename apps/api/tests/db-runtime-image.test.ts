import { execSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dockerfilePath = resolve(apiDirectory, 'Dockerfile');
const prepareRuntimePath = resolve(apiDirectory, 'scripts/prepare-runtime.sh');
const tsconfigDockerPath = resolve(apiDirectory, 'tsconfig.docker.json');
const tsconfigDbDockerPath = resolve(apiDirectory, 'tsconfig.db-docker.json');
const dbRuntimePkgPath = resolve(apiDirectory, 'db-runtime-package.json');

function hasWorkingCommand(command: string): boolean {
  try {
    execSync(`${command} --version`, { stdio: 'ignore', timeout: 15000 });
    return true;
  } catch {
    return false;
  }
}

const dockerAvailable = hasWorkingCommand('docker');

describe('FND-CFG-30: @krona/db in API Docker runtime image', () => {
  describe('Static configuration and build wiring', () => {
    it('defines tsconfig.db-docker.json compiling db package for docker runtime', async () => {
      const content = await readFile(tsconfigDbDockerPath, 'utf8');
      const parsed = JSON.parse(content) as {
        compilerOptions?: {
          declaration?: boolean;
          outDir?: string;
          rootDir?: string;
          paths?: Record<string, string[]>;
        };
      };

      expect(parsed.compilerOptions?.declaration).toBe(true);
      expect(parsed.compilerOptions?.outDir).toBe('./.docker/db/dist');
      expect(parsed.compilerOptions?.rootDir).toBe('../../packages/db/src');
      expect(parsed.compilerOptions?.paths?.['@krona/core']).toContain(
        'apps/api/.docker/core/dist/index.d.ts',
      );
      expect(parsed.compilerOptions?.paths?.['@krona/contracts']).toContain(
        'apps/api/.docker/contracts/dist/index.d.ts',
      );
    });

    it('defines db-runtime-package.json with @krona/db ESM manifest', async () => {
      const content = await readFile(dbRuntimePkgPath, 'utf8');
      const parsed = JSON.parse(content) as {
        name?: string;
        type?: string;
        main?: string;
        exports?: Record<string, string>;
      };

      expect(parsed.name).toBe('@krona/db');
      expect(parsed.type).toBe('module');
      expect(parsed.main).toBe('./dist/index.js');
      expect(parsed.exports?.['.']).toBe('./dist/index.js');
    });

    it('maps @krona/db in apps/api/tsconfig.docker.json', async () => {
      const content = await readFile(tsconfigDockerPath, 'utf8');
      const parsed = JSON.parse(content) as {
        compilerOptions?: {
          paths?: Record<string, string[]>;
        };
      };

      expect(parsed.compilerOptions?.paths?.['@krona/db']).toContain(
        'apps/api/.docker/db/dist/index.d.ts',
      );
    });

    it('wires db compilation and manifest copy in prepare-runtime.sh', async () => {
      const scriptContent = await readFile(prepareRuntimePath, 'utf8');

      expect(scriptContent).toMatch(/tsc\s+--project\s+apps\/api\/tsconfig\.db-docker\.json/);
      expect(scriptContent).toMatch(/mkdir\s+-p\s+[^;\n]*apps\/api\/\.docker\/db/);
      expect(scriptContent).toMatch(
        /cp\s+apps\/api\/db-runtime-package\.json\s+apps\/api\/\.docker\/db\/package\.json/,
      );
    });

    it('copies .docker/db into runtime node_modules in Dockerfile', async () => {
      const dockerfileContent = await readFile(dockerfilePath, 'utf8');

      expect(dockerfileContent).toMatch(
        /COPY\s+--from=build\s+\/workspace\/apps\/api\/\.docker\/db\s+\.\/apps\/api\/node_modules\/@krona\/db/,
      );
    });
  });

  describe.skipIf(!dockerAvailable)('Docker runtime container validation', () => {
    it('verifies @krona/db is present and importable in krona-api:test container', () => {
      const pkgContent = execSync(
        'docker run --rm krona-api:test cat /workspace/apps/api/node_modules/@krona/db/package.json',
        { encoding: 'utf8' },
      );
      const parsed = JSON.parse(pkgContent) as { name?: string };
      expect(parsed.name).toBe('@krona/db');

      const checkImport = execSync(
        'docker run --rm --workdir /workspace/apps/api krona-api:test node --input-type=module -e "import * as db from \'@krona/db\'; if (typeof db.quoteIdentifier !== \'function\') process.exit(1); console.log(\'OK\');"',
        { encoding: 'utf8' },
      );
      expect(checkImport.trim()).toBe('OK');
    });
  });
});
