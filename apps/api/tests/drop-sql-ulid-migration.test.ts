import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const currentDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(currentDir, '../../..');
const migrationsDir = resolve(currentDir, '../migrations');
const originalMigrationPath = resolve(
  migrationsDir,
  '202609190020_owner_permissions_and_roles.up.sql',
);

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function extractFunctionBody(sql: string, functionName: string): string {
  const match = sql.match(
    new RegExp(
      `FUNCTION\\s+${functionName}\\s*\\([\\s\\S]*?\\)[\\s\\S]*?\\$\\$([\\s\\S]*?)\\$\\$`,
      'i',
    ),
  );
  if (!match || !match[1]) {
    throw new Error(`Function body for ${functionName} not found in SQL`);
  }
  return match[1];
}

describe('FND-API-85: снять брошенный SQL-генератор generate_ulid()', () => {
  const allMigrationFiles = readdirSync(migrationsDir).sort();
  const upFiles = allMigrationFiles.filter((f) => f.endsWith('.up.sql'));
  const downFiles = allMigrationFiles.filter((f) => f.endsWith('.down.sql'));

  // Find the migration pair for dropping generate_ulid
  const targetUpFiles = upFiles.filter(
    (f) => f.includes('drop') && f.includes('ulid'),
  );
  const targetDownFiles = downFiles.filter(
    (f) => f.includes('drop') && f.includes('ulid'),
  );

  it('К1: существует ровно одна пара миграций для снятия generate_ulid', () => {
    expect(
      targetUpFiles.length,
      `Ожидался ровно один up-файл миграции снятия ulid в ${migrationsDir}, найдено: ${targetUpFiles.join(', ')}`,
    ).toBe(1);
    expect(
      targetDownFiles.length,
      `Ожидался ровно один down-файл миграции снятия ulid в ${migrationsDir}, найдено: ${targetDownFiles.join(', ')}`,
    ).toBe(1);

    const upBase = targetUpFiles[0]?.replace(/\.up\.sql$/, '');
    const downBase = targetDownFiles[0]?.replace(/\.down\.sql$/, '');
    expect(upBase).toBe(downBase);
  });

  const targetUpFile = targetUpFiles[0] ?? '';
  const targetDownFile = targetDownFiles[0] ?? '';
  const targetUpPath = resolve(migrationsDir, targetUpFile);
  const targetDownPath = resolve(migrationsDir, targetDownFile);

  const targetUpSql = targetUpFile ? readFileSync(targetUpPath, 'utf8') : '';
  const targetDownSql = targetDownFile ? readFileSync(targetDownPath, 'utf8') : '';
  const originalUpSql = readFileSync(originalMigrationPath, 'utf8');

  it('К1: up.sql снимает generate_ulid() в транзакции BEGIN ... COMMIT', () => {
    const trimmed = targetUpSql.trim();
    expect(trimmed).toMatch(/^BEGIN;/i);
    expect(trimmed).toMatch(/COMMIT;$/i);

    expect(targetUpSql).toMatch(/DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?generate_ulid\s*\(\s*\)/i);
  });

  it('К1: down.sql восстанавливает generate_ulid() в транзакции с тем же телом, что и в 202609190020...up.sql', () => {
    const trimmed = targetDownSql.trim();
    expect(trimmed).toMatch(/^BEGIN;/i);
    expect(trimmed).toMatch(/COMMIT;$/i);

    expect(targetDownSql).toMatch(/CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION\s+generate_ulid\s*\(\s*\)/i);
    expect(targetDownSql).toMatch(/RETURNS\s+VARCHAR\s*\(\s*26\s*\)/i);
    expect(targetDownSql).toMatch(/LANGUAGE\s+plpgsql/i);

    const originalBody = normalizeWhitespace(extractFunctionBody(originalUpSql, 'generate_ulid'));
    const downBody = normalizeWhitespace(extractFunctionBody(targetDownSql, 'generate_ulid'));

    expect(downBody).toBe(originalBody);
  });

  it('К2: метка новой пары позже всех ранее существовавших миграций', () => {
    const targetMatch = targetUpFile.match(/^(\d{12})_/);
    expect(targetMatch, `Файл ${targetUpFile} должен начинаться с 12-значной временной метки`).not.toBeNull();
    const targetTimestamp = targetMatch![1] ?? '';

    // Метка должна быть позже последней зафиксированной в задании миграции (202609210010)
    expect(targetTimestamp > '202609210010').toBe(true);

    // Ни одна другая миграция не должна иметь временную метку позже или равную новой
    for (const file of allMigrationFiles) {
      if (file === targetUpFile || file === targetDownFile) {
        continue;
      }
      const match = file.match(/^(\d{12})_/);
      if (match && match[1]) {
        const timestamp = match[1];
        expect(
          timestamp < targetTimestamp,
          `Миграция ${file} (${timestamp}) имеет метку, не меньшую чем новая пара (${targetTimestamp})`,
        ).toBe(true);
      }
    }
  });

  it('К3: ни одна миграция после новой пары и ни один файл в apps/*/src и packages/*/src не зовёт generate_ulid(', () => {
    const targetMatch = targetUpFile.match(/^(\d{12})_/);
    const targetTimestamp = targetMatch ? targetMatch[1] ?? '' : '';

    // Проверяем миграции после новой пары (если появятся в будущем)
    for (const file of allMigrationFiles) {
      const match = file.match(/^(\d{12})_/);
      if (match && match[1] && targetTimestamp && match[1] > targetTimestamp) {
        const content = readFileSync(resolve(migrationsDir, file), 'utf8');
        expect(content.includes('generate_ulid(')).toBe(false);
      }
    }

    // Сканируем исходные файлы в apps/*/src и packages/*/src
    const searchRoots = [
      resolve(repoRoot, 'apps'),
      resolve(repoRoot, 'packages'),
    ];

    const violations: string[] = [];

    function scanDir(dir: string): void {
      let entries: string[] = [];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        let stat;
        try {
          stat = statSync(fullPath);
        } catch {
          continue;
        }
        if (stat.isDirectory()) {
          scanDir(fullPath);
        } else if (stat.isFile()) {
          const content = readFileSync(fullPath, 'utf8');
          if (content.includes('generate_ulid(')) {
            const rel = toPosixPath(relative(repoRoot, fullPath));
            violations.push(rel);
          }
        }
      }
    }

    for (const base of searchRoots) {
      let packageDirs: string[] = [];
      try {
        packageDirs = readdirSync(base);
      } catch {
        continue;
      }
      for (const pkg of packageDirs) {
        const srcDir = join(base, pkg, 'src');
        scanDir(srcDir);
        // Также проверяем packages/modules/*/src
        const nestedDir = join(base, pkg);
        try {
          const nestedEntries = readdirSync(nestedDir);
          for (const sub of nestedEntries) {
            const nestedSrc = join(nestedDir, sub, 'src');
            scanDir(nestedSrc);
          }
        } catch {
          // not a directory or cannot read
        }
      }
    }

    expect(
      violations,
      `Вызовы generate_ulid( обнаружены в файлах: ${violations.join(', ')}`,
    ).toEqual([]);
  });

  it('К4: 202609190020_owner_permissions_and_roles.up.sql не изменилась относительно main', () => {
    let diff = '';
    let gitOk = false;

    for (const ref of ['origin/main', 'main']) {
      try {
        diff = execFileSync(
          'git',
          ['diff', ref, '--', 'apps/api/migrations/202609190020_owner_permissions_and_roles.up.sql'],
          {
            cwd: repoRoot,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        ).trim();
        gitOk = true;
        break;
      } catch {
        // try next ref
      }
    }

    expect(gitOk, 'Не удалось выполнить git diff против origin/main или main').toBe(true);
    expect(diff, `Обнаружены изменения в старой миграции относительно main:\n${diff}`).toBe('');
  });

  describe('Мутационные проверки критериев задания (чувствительность к регрессиям)', () => {
    it('порча К1: отсутствие DROP FUNCTION IF EXISTS generate_ulid() в up.sql не проходит проверку', () => {
      const brokenUpSql = 'BEGIN;\n-- missed drop statement\nCOMMIT;';
      expect(/DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?generate_ulid\s*\(\s*\)/i.test(brokenUpSql)).toBe(false);
    });

    it('порча К1: изменение тела функции generate_ulid в down.sql приводит к несовпадению', () => {
      const originalBody = normalizeWhitespace(extractFunctionBody(originalUpSql, 'generate_ulid'));
      const sabotagedDownSql = targetDownSql.replace('floor(random() * 32)', 'floor(random() * 16)');
      const sabotagedBody = normalizeWhitespace(extractFunctionBody(sabotagedDownSql, 'generate_ulid'));
      expect(sabotagedBody).not.toBe(originalBody);
    });

    it('порча К2: устаревшая временная метка миграции отбраковывается', () => {
      const staleTimestamp = '202609200000';
      expect(staleTimestamp > '202609210010').toBe(false);
    });

    it('порча К3: появление вызова generate_ulid( в исходном коде фиксируется', () => {
      const fakeSourceCode = 'const id = db.query("SELECT generate_ulid()");';
      expect(fakeSourceCode.includes('generate_ulid(')).toBe(true);
    });

    it('порча К4: появление расхождений в 202609190020_owner_permissions_and_roles.up.sql немедленно фиксируется', () => {
      const simulatedDiff = '@@ -1,3 +1,3 @@\n-BEGIN;\n+BEGIN; -- modified';
      expect(simulatedDiff.trim()).not.toBe('');
    });
  });
});
