import { describe, expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const thisDir = resolve(fileURLToPath(new URL('.', import.meta.url)));
const apiDir = resolve(thisDir, '..');
const repoRoot = resolve(apiDir, '../..');
const apiSrcDir = resolve(apiDir, 'src');

function toPosixPath(filePath: string): string {
  return filePath.replaceAll('\\', '/');
}

function toRepoRelativePath(filePath: string): string {
  const normFile = toPosixPath(filePath);
  const normRoot = toPosixPath(repoRoot);
  let rel = normFile;
  if (rel.toLowerCase().startsWith(normRoot.toLowerCase())) {
    rel = rel.slice(normRoot.length);
  } else {
    rel = normFile.replace(normRoot, '');
  }
  return rel.startsWith('/') ? rel : `/${rel}`;
}

async function getApiSourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts'))
    .map((entry) => resolve(entry.parentPath || dir, entry.name));
}

describe('FND-API-76 finding 2: permissions self-check and surface integrity', () => {
  it('нормализует пути к posix-виду при разделителях Windows и Linux', () => {
    expect(toRepoRelativePath(`${repoRoot}/apps/api/src/permissions.ts`)).toBe(
      '/apps/api/src/permissions.ts',
    );
    const winRepoRoot = repoRoot.replaceAll('/', '\\');
    const winFilePath = `${winRepoRoot}\\apps\\api\\src\\permissions.ts`;
    expect(toRepoRelativePath(winFilePath)).toBe('/apps/api/src/permissions.ts');
  });

  it('apps/api/src/self-check.ts удалён из боевого кода', () => {
    const selfCheckFile = resolve(apiSrcDir, 'self-check.ts');
    expect(existsSync(selfCheckFile)).toBe(false);
  });

  it('поиск по apps/api/src не находит упоминаний self-check (критерий 1)', async () => {
    const files = await getApiSourceFiles(apiSrcDir);
    expect(files.length).toBeGreaterThan(0);

    const matches: string[] = [];
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      if (/self-check/i.test(content)) {
        matches.push(toRepoRelativePath(file));
      }
    }
    expect(matches).toEqual([]);
  });

  it('поиск по apps/api/src не находит второго имени BOOTSTRAP_ADMIN_PERMISSIONS (критерий 1)', async () => {
    const files = await getApiSourceFiles(apiSrcDir);
    expect(files.length).toBeGreaterThan(0);

    const matches: string[] = [];
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      if (content.includes('BOOTSTRAP_ADMIN_PERMISSIONS')) {
        matches.push(toRepoRelativePath(file));
      }
    }
    expect(matches).toEqual([]);
  });

  it('scripts/check-permissions.mjs существует и проходит успешно (критерий 2 и 3)', () => {
    const scriptPath = resolve(repoRoot, 'scripts/check-permissions.mjs');
    expect(existsSync(scriptPath)).toBe(true);

    const stdout = execFileSync('node', [scriptPath], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 10000,
    });

    expect(stdout).toContain('Проверка прав пройдена: 16 прав в коде, 4 роли в переводах базы согласованы с кодом.');
  });
});
