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
    expect(res.stats.markdown).toBeGreaterThan(0);
    expect(res.stats.docs).toBeGreaterThan(0);
    expect(res.stats.adr).toBeGreaterThan(0);
    expect(res.stats.erd).toBeGreaterThan(0);
    expect(res.stats.pilot).toBeGreaterThan(0);
    expect(res.stats.root).toBeGreaterThan(0);
    expect(res.stats.openapi).toBe(1);
    expect(res.stats.requirements).toBeGreaterThan(0);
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
    it('allows sequential addition of Markdown files without breaking check-docs or requiring manual intervention', async () => {
      const initial = (await checkDocs()) as CheckDocsResult;
      expect(initial.ok).toBe(true);
      const initialCount = initial.stats.markdown;

      const fileBranch1 = normalizePath(join(rootDir, 'docs', 'temp-branch-1-doc.md'));
      const fileBranch2 = normalizePath(join(rootDir, 'docs', 'temp-branch-2-doc.md'));

      try {
        // Симулируем вливание ветки 1
        writeFileSync(fileBranch1, '# Branch 1 Document\n\nContent for branch 1.\n', 'utf8');
        const afterBranch1 = (await checkDocs()) as CheckDocsResult;
        expect(afterBranch1.ok).toBe(true);
        expect(afterBranch1.problems).toEqual([]);
        expect(afterBranch1.stats.markdown).toBe(initialCount + 1);

        // Симулируем вливание ветки 2 поверх без правок VALIDATION-REPORT.md
        writeFileSync(fileBranch2, '# Branch 2 Document\n\nContent for branch 2.\n', 'utf8');
        const afterBranch2 = (await checkDocs()) as CheckDocsResult;
        expect(afterBranch2.ok).toBe(true);
        expect(afterBranch2.problems).toEqual([]);
        expect(afterBranch2.stats.markdown).toBe(initialCount + 2);

        // CLI запуск scripts/check-docs.mjs также успешен (код 0)
        const cliRun = spawnSync(process.execPath, ['scripts/check-docs.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(0);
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

      // После очистки дерево снова в исходном состоянии
      const restored = (await checkDocs()) as CheckDocsResult;
      expect(restored.ok).toBe(true);
      expect(restored.stats.markdown).toBe(initialCount);
    });
  });

  describe('Критерий 2: три вида порчи обязаны ронять прогон', () => {
    it('порча 1: битая ссылка в Markdown роняет проверку checkDocs и CLI', async () => {
      const badLinkFile = normalizePath(join(rootDir, 'docs', 'temp-broken-link.md'));
      const linkTarget = 'docs/non-existent-target-file.md';

      try {
        writeFileSync(
          badLinkFile,
          `# Broken Link Document\n\nLink to [missing](${linkTarget}).\n`,
          'utf8',
        );

        const res = (await checkDocs()) as CheckDocsResult;
        expect(res.ok).toBe(false);

        const problems = res.problems.map(normalizeProblem);
        const linkProblem = problems.find(
          (p) => p.file === 'docs/temp-broken-link.md' && p.message.includes('битая ссылка'),
        );
        expect(linkProblem).toBeDefined();
        expect(linkProblem?.message).toContain(linkTarget);

        const cliRun = spawnSync(process.execPath, ['scripts/check-docs.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(1);
        expect(cliRun.stderr + cliRun.stdout).toContain('битая ссылка');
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

        const combinedOutput = cliRun.stderr + cliRun.stdout;
        expect(combinedOutput).toContain('locales/en/common.json');
        expect(combinedOutput).toContain('нет ключа __fnd_doc_test_missing_key');
        expect(combinedOutput).toContain('есть в locales/ru/common.json');
      } finally {
        writeFileSync(ruLocalePath, originalRuJson, 'utf8');
      }

      // Проверяем, что после восстановления локали чистые
      const cleanRun = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
        encoding: 'utf8',
        cwd: rootDir,
      });
      expect(cleanRun.status).toBe(0);
    });

    it('порча 3a: невалидный UTF-8 в Markdown роняет проверку', async () => {
      const badEncodingFile = normalizePath(join(rootDir, 'docs', 'temp-invalid-utf8.md'));

      try {
        // Невалидная байтовая последовательность UTF-8 (C3 28)
        writeFileSync(badEncodingFile, Buffer.from([0xc3, 0x28]));

        const res = (await checkDocs()) as CheckDocsResult;
        expect(res.ok).toBe(false);

        const problems = res.problems.map(normalizeProblem);
        const encodingProblem = problems.find(
          (p) =>
            p.file === 'docs/temp-invalid-utf8.md' &&
            p.message.includes('недопустимая кодировка: файл не является корректным UTF-8'),
        );
        expect(encodingProblem).toBeDefined();

        const cliRun = spawnSync(process.execPath, ['scripts/check-docs.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(1);
        expect(cliRun.stderr + cliRun.stdout).toContain('недопустимая кодировка');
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

        const res = (await checkDocs()) as CheckDocsResult;
        expect(res.ok).toBe(false);

        const problems = res.problems.map(normalizeProblem);
        const nulProblem = problems.find(
          (p) =>
            p.file === 'docs/temp-nul-bytes.md' &&
            p.message.includes('содержит NUL-байты — вероятно, фрагмент в другой кодировке'),
        );
        expect(nulProblem).toBeDefined();

        const cliRun = spawnSync(process.execPath, ['scripts/check-docs.mjs'], {
          encoding: 'utf8',
          cwd: rootDir,
        });
        expect(cliRun.status).toBe(1);
        expect(cliRun.stderr + cliRun.stdout).toContain('содержит NUL-байты');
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
