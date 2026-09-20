import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { readdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = resolve(__filename, '..');

/**
 * Нормализация пути к POSIX-формату (косые черты).
 * Правило 5: на Windows разделитель '\\', на Linux '/'. Приводим пути в одном месте.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

/**
 * Рекурсивный поиск файлов TypeScript в исходниках.
 * Исключает dist и node_modules.
 */
function getSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    const posixPath = toPosix(fullPath);
    if (entry.isDirectory()) {
      if (entry.name === 'dist' || entry.name === 'node_modules') {
        continue;
      }
      results.push(...getSourceFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
      if (!posixPath.includes('/dist/')) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

const BOUNDARY_DISABLE_PATTERN = /boundaries\/dependencies/;

interface DisableViolation {
  file: string;
  line: number;
  text: string;
}

function findBoundaryDisables(filePath: string, content: string): DisableViolation[] {
  const violations: DisableViolation[] = [];
  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (BOUNDARY_DISABLE_PATTERN.test(line)) {
      violations.push({
        file: toPosix(filePath),
        line: idx + 1,
        text: line.trim(),
      });
    }
  });
  return violations;
}

const CONFIG_IMPORT_PATTERN =
  /(?:import\s+(?:type\s+)?[\s\S]*?from\s+['"]@krona\/config(?:\/[^'"]*)?['"]|export\s+(?:type\s+)?[\s\S]*?from\s+['"]@krona\/config(?:\/[^'"]*)?['"]|import\s*\(\s*['"]@krona\/config(?:\/[^'"]*)?['"]\s*\)|require\s*\(\s*['"]@krona\/config(?:\/[^'"]*)?['"]\s*\)|from\s+['"]@krona\/config(?:\/[^'"]*)?['"]|['"]@krona\/config(?:\/[^'"]*)?['"])/;

interface CoreImportViolation {
  file: string;
  line: number;
  text: string;
}

function findConfigImportsInCore(filePath: string, content: string): CoreImportViolation[] {
  const violations: CoreImportViolation[] = [];
  if (CONFIG_IMPORT_PATTERN.test(content)) {
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes('@krona/config')) {
        violations.push({
          file: toPosix(filePath),
          line: idx + 1,
          text: line.trim(),
        });
      }
    });
    // Если многострочный импорт не поймался построчно:
    if (violations.length === 0) {
      violations.push({
        file: toPosix(filePath),
        line: 1,
        text: 'Multiline @krona/config import detected',
      });
    }
  }
  return violations;
}

describe('FND-CFG-38 — Границы пакета настроек и ядра (packages/config)', () => {
  const srcDir = resolve(__dirname, '../src');
  const coreSrcDir = resolve(__dirname, '../../core/src');

  it('К1. Исключений не осталось: ни одной строки отключения boundaries/dependencies в packages/config/src', () => {
    const sourceFiles = getSourceFiles(srcDir);
    expect(sourceFiles.length).toBeGreaterThanOrEqual(32);

    const allViolations: DisableViolation[] = [];
    for (const filePath of sourceFiles) {
      const content = readFileSync(filePath, 'utf-8');
      const violations = findBoundaryDisables(filePath, content);
      allViolations.push(...violations);
    }

    expect(allViolations).toEqual([]);
  });

  it('К2. Кольца нет: packages/core/src не содержит импортов @krona/config в любом виде', () => {
    const coreFiles = getSourceFiles(coreSrcDir);
    expect(coreFiles.length).toBeGreaterThanOrEqual(10);

    const allViolations: CoreImportViolation[] = [];
    for (const filePath of coreFiles) {
      const content = readFileSync(filePath, 'utf-8');
      const violations = findConfigImportsInCore(filePath, content);
      allViolations.push(...violations);
    }

    expect(allViolations).toEqual([]);
  });

  it(
    'К3. Прямое направление разрешено: файл настроек, импортирующий @krona/core без строки отключения, проходит линтер',
    async () => {
      // 1. Проверяем реальный файл пакета, импортирующий @krona/core без строки отключения
      const bytesFile = resolve(srcDir, 'bytes.ts');
      const bytesContent = readFileSync(bytesFile, 'utf-8');
      expect(bytesContent).toContain('@krona/core');
      expect(bytesContent).not.toContain('boundaries/dependencies');

      const eslint = new ESLint();
      const results = await eslint.lintFiles([bytesFile]);
      const boundaryErrors = (results[0]?.messages ?? []).filter(
        (m) => m.ruleId === 'boundaries/dependencies',
      );
      expect(boundaryErrors).toHaveLength(0);
      expect(results[0]?.errorCount).toBe(0);

      // 2. Проверяем свежесозданный временный файл настроек с импортом core без отключения
      const tempFilePath = resolve(srcDir, '__temp_k3_boundary_check.ts');
      const sampleCode = `import { type Result, type ValidationError, ok } from '@krona/core';\n\nexport function checkBoundary(): Result<boolean, ValidationError> {\n  return ok(true);\n}\n`;

      try {
        writeFileSync(tempFilePath, sampleCode, 'utf-8');
        const tempResults = await eslint.lintFiles([tempFilePath]);
        const tempBoundaryErrors = (tempResults[0]?.messages ?? []).filter(
          (m) => m.ruleId === 'boundaries/dependencies',
        );
        expect(tempBoundaryErrors).toHaveLength(0);
        expect(tempResults[0]?.errorCount).toBe(0);
      } finally {
        try {
          unlinkSync(tempFilePath);
        } catch {
          // ignore cleanup error
        }
      }
    },
    20000,
    // Бюджет 20 000 мс: вызов in-process ESLint на двух файлах (bytes.ts и временном файле).
    // Нагруженный раннер укладывается в 2-4 с, лимит взят с запасом под холодный запуск ESLint.
  );

  it('К4. Проверка смотрит на исходники (src/**), а не на собранное (dist/**)', () => {
    const sourceFiles = getSourceFiles(srcDir);
    expect(sourceFiles.length).toBeGreaterThan(0);

    for (const f of sourceFiles) {
      const posix = toPosix(f);
      expect(posix).toContain('/packages/config/src/');
      expect(posix).not.toContain('/packages/config/dist/');
      expect(posix).not.toContain('/dist/');
    }

    const configDir = resolve(__dirname, '..');
    const distDir = resolve(configDir, 'dist');
    try {
      const distEntries = readdirSync(distDir);
      expect(distEntries.length).toBeGreaterThan(0);
      const posixSourceFiles = new Set(sourceFiles.map(toPosix));
      for (const entry of distEntries) {
        const fullDistPath = toPosix(join(distDir, entry));
        expect(posixSourceFiles.has(fullDistPath)).toBe(false);
      }
    } catch {
      // dist может не существовать до сборки
    }
  });

  describe('Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('Порча (а): возврат строки отключения в файл настроек обязан ронять проверку К1', () => {
      const sabotagedContent = `/* eslint-disable boundaries/dependencies */\nexport const x = 1;\n`;
      const violations = findBoundaryDisables('packages/config/src/sabotaged.ts', sabotagedContent);
      expect(violations.length).toBe(1);
      expect(violations[0].line).toBe(1);
      expect(violations[0].text).toContain('boundaries/dependencies');
    });

    it('Порча (б): добавление любого импорта @krona/config в ядро обязано ронять проверку К2', () => {
      const variants = [
        `import { AppConfig } from '@krona/config';`,
        `import * as Config from '@krona/config';`,
        `import type { AppConfig } from '@krona/config';`,
        `import type * as Config from '@krona/config';`,
        `import '@krona/config';`,
        `export { AppConfig } from '@krona/config';`,
        `export * from '@krona/config';`,
        `export type { AppConfig } from '@krona/config';`,
        `const cfg = await import('@krona/config');`,
        `const cfg = require('@krona/config');`,
        `import {\n  AppConfig,\n} from '@krona/config';`,
        `import type {\n  AppConfig,\n} from '@krona/config/sub';`,
      ];

      for (const variant of variants) {
        const violations = findConfigImportsInCore('packages/core/src/sabotaged.ts', variant);
        expect(violations.length, `Должен поймать: ${variant}`).toBeGreaterThan(0);
      }
    });

    it(
      'Порча (в): возврат в правило запрета на импорт ядра из настроек обязан ронять линтер',
      async () => {
        const bytesFile = resolve(srcDir, 'bytes.ts');
        const sabotagedEslint = new ESLint({
          overrideConfig: [
            {
              rules: {
                'boundaries/dependencies': [
                  'error',
                  {
                    default: 'disallow',
                    policies: [
                      {
                        from: { element: { type: 'config' } },
                        allow: [{ to: { element: { type: 'config' } } }],
                      },
                    ],
                  },
                ],
              },
            },
          ],
        });

        const results = await sabotagedEslint.lintFiles([bytesFile]);
        const boundaryErrors = (results[0]?.messages ?? []).filter(
          (m) => m.ruleId === 'boundaries/dependencies',
        );

        expect(results[0]?.errorCount).toBeGreaterThan(0);
        expect(boundaryErrors.length).toBeGreaterThan(0);
        expect(boundaryErrors[0]?.message).toContain(
          'There is no policy allowing dependencies from elements of type "config" to elements of type "core"',
        );
      },
      20000,
    );
  });
});
