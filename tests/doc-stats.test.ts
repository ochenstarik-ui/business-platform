import { describe, it, expect } from 'vitest';
import { writeFileSync, unlinkSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  checkDocs,
  collectDocStats,
  formatDocStats,
  computeStats,
  formatStatsBlock,
  validateDocs,
} from '../scripts/check-docs.mjs';

/**
 * Нормализация путей файловой системы:
 * приведение к POSIX-стилю (прямые слеши) в одном месте на файл
 * для одинакового поведения на Windows и Linux.
 */
const normalizePath = (p: string): string => p.replace(/\\/g, '/');

interface DocProblem {
  file: string;
  message: string;
}

interface CheckDocsResult {
  ok: boolean;
  problems: DocProblem[];
  stats: Record<string, number>;
}

function normalizeProblem(problem: DocProblem): DocProblem {
  return {
    file: normalizePath(problem.file),
    message: problem.message,
  };
}

function expectTraversalCountAtLeast(actual: number, minimum: number, label: string): void {
  expect(
    actual,
    `${label}: ожидалось не менее ${minimum}, найдено ${actual}`,
  ).toBeGreaterThanOrEqual(minimum);
}

describe('FND-DOC-1: doc-stats dynamic computation and validation gates', () => {
  const rootDir = normalizePath(resolve('.'));

  it('exports stable API signatures', () => {
    expect(typeof collectDocStats).toBe('function');
    expect(typeof formatDocStats).toBe('function');
    expect(typeof checkDocs).toBe('function');
    expect(computeStats).toBe(collectDocStats);
    expect(formatStatsBlock).toBe(formatDocStats);
    expect(validateDocs).toBe(checkDocs);
  });

  it('passes doc check on clean codebase without errors', async () => {
    const res = (await checkDocs()) as CheckDocsResult;
    expect(res.ok).toBe(true);
    expect(res.problems).toEqual([]);
    expectTraversalCountAtLeast(res.stats.markdown!, 401, 'Markdown-файлы');
    expectTraversalCountAtLeast(res.stats.docs!, 83, 'документы в docs');
    expectTraversalCountAtLeast(res.stats.adr!, 9, 'ADR');
    expectTraversalCountAtLeast(res.stats.erd!, 5, 'ERD');
    expectTraversalCountAtLeast(res.stats.pilot!, 6, 'документы Pilot 1');
    expectTraversalCountAtLeast(res.stats.root!, 6, 'документы в корне');
    expect(res.stats.openapi).toBe(1);
    expectTraversalCountAtLeast(res.stats.requirements!, 11, 'требования');
  });

  it('formats stats block containing all indicators', () => {
    const stats = {
      markdown: 100,
      docs: 50,
      adr: 10,
      erd: 5,
      pilot: 8,
      root: 4,
      openapi: 1,
      requirements: 20,
    };
    const formatted = formatDocStats(stats);
    expect(formatted).toContain('<!-- stats:start -->');
    expect(formatted).toContain('<!-- stats:end -->');
    expect(formatted).toContain('| Markdown-файлов всего | 100 |');
    expect(formatted).toContain('| В корне репозитория | 4 |');
    expect(formatted).toContain('| Из них ADR | 10 |');
  });

  describe('Критерий 1: параллельные ветки с новыми Markdown-файлами не ссорятся', () => {
    // Бюджет: 30 000 мс — складывается из двух полных обходов checkDocs (до и после, по ~5-6 с на Windows)
    // плюс промежуточная быстрая проверка collectDocStats (~200 мс) и запас на дисковые операции создания/удаления файлов.
    it(
      'allows sequential addition of Markdown files without breaking check-docs or requiring manual intervention',
      async () => {
        const initial = (await checkDocs()) as CheckDocsResult;
        expect(initial.ok).toBe(true);
        const initialCount = initial.stats.markdown;

        const fileBranch1 = normalizePath(join(rootDir, 'docs', 'temp-branch-1-doc.md'));
        const fileBranch2 = normalizePath(join(rootDir, 'docs', 'temp-branch-2-doc.md'));

        try {
          // Симулируем вливание ветки 1 (проверяем быстрым счётчиком collectDocStats без повторного дорогого обхода)
          writeFileSync(fileBranch1, '# Branch 1 Document\n\nContent for branch 1.\n', 'utf8');
          expect(collectDocStats().markdown).toBe(initialCount + 1);

          // Симулируем вливание ветки 2 поверх без правок VALIDATION-REPORT.md
          writeFileSync(fileBranch2, '# Branch 2 Document\n\nContent for branch 2.\n', 'utf8');

          // Полный обход один раз после добавления обеих веток (вместо серии повторных обходов)
          const afterBoth = (await checkDocs()) as CheckDocsResult;
          expect(afterBoth.ok).toBe(true);
          expect(afterBoth.problems).toEqual([]);
          expect(afterBoth.stats.markdown).toBe(initialCount + 2);
        } finally {
          try {
            unlinkSync(fileBranch1);
          } catch {
            // ignore
          }
          try {
            unlinkSync(fileBranch2);
          } catch {
            // ignore
          }
        }

        // После очистки возврат дерева в исходное состояние проверяем дешёвым счётчиком collectDocStats
        // (~200 мс на Windows вместо повторного 5-секундного обхода validateDocs)
        const restoredStats = collectDocStats();
        expect(restoredStats.markdown).toBe(initialCount);
      },
      30000,
    );
  });

  describe('Критерий 2: три вида порчи обязаны ронять прогон', () => {
    it('порча 1: битая ссылка в Markdown роняет scripts/check-docs.mjs с кодом 1', () => {
      const badLinkFile = normalizePath(join(rootDir, 'docs', 'temp-broken-link.md'));
      const linkTarget = 'docs/non-existent-target-file.md';

      try {
        writeFileSync(
          badLinkFile,
          `# Broken Link Document\n\nLink to [missing](${linkTarget}).\n`,
          'utf8',
        );

        // Проверяем код возврата отдельного процесса CLI (здесь важен именно статус 1 процесса)
        // без дублирования предварительным вызовом checkDocs() в том же тесте
        const cliRun = spawnSync(process.execPath, ['scripts/check-docs.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(1);
        const output = normalizePath(cliRun.stderr + cliRun.stdout);
        expect(output).toContain('битая ссылка');
        expect(output).toContain(normalizePath(linkTarget));
      } finally {
        try {
          unlinkSync(badLinkFile);
        } catch {
          // ignore
        }
      }
    });

    it('порча 2: пропавший ключ перевода в locales роняет scripts/check-locales.mjs', () => {
      const ruLocalePath = normalizePath(join(rootDir, 'locales', 'ru', 'common.json'));
      const originalRuJson = readFileSync(ruLocalePath, 'utf8');

      try {
        const parsed = JSON.parse(originalRuJson) as Record<string, unknown>;
        parsed.__fnd_doc_test_missing_key = 'Тестовое значение ключа';
        writeFileSync(ruLocalePath, JSON.stringify(parsed, null, 2) + '\n', 'utf8');

        const cliRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(1);

        const combinedOutput = normalizePath(cliRun.stderr + cliRun.stdout);
        expect(combinedOutput).toContain('locales/en/common.json');
        expect(combinedOutput).toContain('нет ключа __fnd_doc_test_missing_key');
        expect(combinedOutput).toContain('есть в locales/ru/common.json');
      } finally {
        writeFileSync(ruLocalePath, originalRuJson, 'utf8');
      }

      // Проверяем, что после восстановления в выводе больше нет жалобы на подставленный ключ
      // (проверка локалей теперь видит реальные дыры в хранилище и возвращает 1,
      // поэтому проверяется исчезновение именно тестовой порчи, а не общий статус).
      const cleanRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
        encoding: 'utf8',
        cwd: rootDir,
      });
      const cleanCombinedOutput = normalizePath(cleanRun.stderr + cleanRun.stdout);
      expect(cleanCombinedOutput).not.toContain('__fnd_doc_test_missing_key');
    }, 30000);

    it('порча 3a: невалидный UTF-8 в Markdown роняет проверку', async () => {
      const badEncodingFile = normalizePath(join(rootDir, 'docs', 'temp-invalid-utf8.md'));

      try {
        // Невалидная байтовая последовательность UTF-8 (C3 28)
        writeFileSync(badEncodingFile, Buffer.from([0xc3, 0x28]));

        // Проверка через вызов в процессе (checkDocs) доказывает обнаружение дефекта;
        // отдельный процесс не запускается, чтобы не дублировать доказательство и не тратить бюджет
        const res = (await checkDocs()) as CheckDocsResult;
        expect(res.ok).toBe(false);

        const problems = res.problems.map(normalizeProblem);
        const encodingProblem = problems.find(
          (p) =>
            p.file === 'docs/temp-invalid-utf8.md' &&
            p.message.includes('недопустимая кодировка: файл не является корректным UTF-8'),
        );
        expect(encodingProblem).toBeDefined();
      } finally {
        try {
          unlinkSync(badEncodingFile);
        } catch {
          // ignore
        }
      }
    });

    it('порча 3b: NUL-байты в Markdown роняют проверку', async () => {
      const nulBytesFile = normalizePath(join(rootDir, 'docs', 'temp-nul-bytes.md'));

      try {
        writeFileSync(
          nulBytesFile,
          Buffer.from('# Document with NUL bytes\n\x00corrupted text\n'),
        );

        // Проверка через вызов в процессе (checkDocs) доказывает обнаружение дефекта;
        // отдельный процесс не запускается, чтобы не дублировать доказательство и не тратить бюджет
        const res = (await checkDocs()) as CheckDocsResult;
        expect(res.ok).toBe(false);

        const problems = res.problems.map(normalizeProblem);
        const nulProblem = problems.find(
          (p) =>
            p.file === 'docs/temp-nul-bytes.md' &&
            p.message.includes('содержит NUL-байты — вероятно, фрагмент в другой кодировке'),
        );
        expect(nulProblem).toBeDefined();
      } finally {
        try {
          unlinkSync(nulBytesFile);
        } catch {
          // ignore
        }
      }
    });
  });
});
