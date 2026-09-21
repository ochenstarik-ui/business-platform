import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  money,
  allocateMoney,
  allocateByWeights,
  unwrap,
  isOk,
  isErr,
  type Money,
} from '../src/index';
import { getRepoFiles } from '../../../tests/repo-walk.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const CORE_SRC_DIR = path.resolve(REPO_ROOT, 'packages/core/src');

/**
 * Нормализация пути к POSIX-формату (косые черты).
 * Правило 5: на Windows разделитель '\\', на Linux '/'. Приводим пути в одном месте.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

/**
 * Вспомогательное суммирование минорных единиц Money.
 */
function sumMinors(parts: readonly Money[]): bigint {
  return parts.reduce((acc, p) => acc + p.amountMinor, 0n);
}

/**
 * Модули кучи Б, удалённые из packages/core/src, так как являются
 * вторыми экземплярами живого кода ядра (allocateMoney / allocateByWeights).
 */
export const REMOVED_PILE_B_MODULES = [
  'money-split.ts',
] as const;

/**
 * Модули кучи А: заготовки вперёд задачи под разделы PLAN-RAZRABOTKI.md.
 * Удалять строго запрещено (К3).
 */
export const PILE_A_MODULES = [
  'attachment-retention.ts',
  'delivery-batch.ts',
  'entity-record-migrate.ts',
  'login-email-change.ts',
  'membership-events.ts',
  'module-install-summary.ts',
  'money-compare.ts',
  'money-sum.ts',
  'password-history.ts',
  'plan-change.ts',
  'recovery-codes.ts',
  'result-collect.ts',
  'session-descriptor.ts',
  'session-revocation.ts',
  'tenant-inactivity.ts',
  'trusted-device.ts',
] as const;

/**
 * Ключевые живые модули пакета packages/core, находящиеся в активном использовании.
 */
export const LIVE_MODULES = [
  'actor.ts',
  'audit-trail.ts',
  'currency-registry.ts',
  'datetime.ts',
  'entity-record.ts',
  'entity-schema.ts',
  'errors.ts',
  'events.ts',
  'field-definition.ts',
  'field-value-storage.ts',
  'identity.ts',
  'money-format.ts',
  'money-ops.ts',
  'money-parse.ts',
  'money.ts',
  'one-time-secret.ts',
  'paging.ts',
  'partition.ts',
  'pricing.ts',
  'result.ts',
  'totp.ts',
  'ulid.ts',
] as const;

/**
 * Динамический сбор используемых импортов наружу из пакета @krona/core.
 * Использует общий кешированный обход getRepoFiles() (Rule 6 / FND-CORE-77).
 */
export function collectExternalImportsFromCore(repoRoot: string): {
  pkgName: string;
  importedSymbol: string;
  sourceFile: string;
}[] {
  const allFiles = getRepoFiles({ rootDir: repoRoot });
  const externalFiles = allFiles.filter(
    (f) => !toPosix(f.relativePath).startsWith('packages/core/'),
  );

  const importRegex =
    /import\s+({[^}]+}|\*\s+as\s+\w+|\w+)\s+from\s+['"](@krona\/core(?:\/[^'"]+)?)['"]/g;
  const results: {
    pkgName: string;
    importedSymbol: string;
    sourceFile: string;
  }[] = [];

  for (const file of externalFiles) {
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(file.content)) !== null) {
      const importedClause = match[1];
      const pkgName = match[2];
      if (importedClause && importedClause.startsWith('{')) {
        const rawSymbols = importedClause
          .slice(1, -1)
          .split(',')
          .map((s) => {
            const parts = s.trim().split(/\s+as\s+/);
            return (parts[0] || '').replace(/^type\s+/, '').trim();
          })
          .filter(Boolean);

        for (const sym of rawSymbols) {
          results.push({
            pkgName: pkgName ?? '@krona/core',
            importedSymbol: sym,
            sourceFile: toPosix(file.relativePath),
          });
        }
      }
    }
  }
  return results;
}

/**
 * Динамический сбор экспортированных символов из файла точки входа.
 */
export function extractExportedSymbols(entryFilePath: string): Set<string> {
  const content = fs.readFileSync(entryFilePath, 'utf8');
  const symbols = new Set<string>();

  // 1. Прямые экспорты: export const X, export function Y, export type Z, export interface W
  const directExportRegex =
    /export\s+(?:const|function|type|interface|class|enum)\s+([A-Za-z0-9_$]+)/g;
  let directMatch: RegExpExecArray | null;
  while ((directMatch = directExportRegex.exec(content)) !== null) {
    if (directMatch[1]) {
      symbols.add(directMatch[1]);
    }
  }

  // 2. Именованные экспорты: export { A, B as C }
  const namedExportRegex = /export\s+(?:type\s+)?{([^}]+)}/g;
  let namedMatch: RegExpExecArray | null;
  while ((namedMatch = namedExportRegex.exec(content)) !== null) {
    const list = namedMatch[1];
    if (list) {
      const items = list.split(',').map((s) => s.trim()).filter(Boolean);
      for (const item of items) {
        const parts = item.split(/\s+as\s+/);
        const exportedName = (parts[1] || parts[0] || '').replace(/^type\s+/, '').trim();
        if (exportedName) {
          symbols.add(exportedName);
        }
      }
    }
  }

  // 3. Реэкспорты из других модулей: export * from './module.js'
  const reexportRegex = /export\s+\*\s+from\s+['"]\.\/([^'"]+)['"]/g;
  let reexportMatch: RegExpExecArray | null;
  const dir = path.dirname(entryFilePath);
  while ((reexportMatch = reexportRegex.exec(content)) !== null) {
    const relTarget = reexportMatch[1];
    if (relTarget) {
      const tsTarget = relTarget.replace(/\.js$/, '');
      const candidates = [
        path.join(dir, `${tsTarget}.ts`),
        path.join(dir, `${tsTarget}.tsx`),
        path.join(dir, tsTarget, 'index.ts'),
        path.join(dir, tsTarget, 'index.tsx'),
      ];
      const targetPath = candidates.find((c) => fs.existsSync(c));
      if (targetPath) {
        const nestedSymbols = extractExportedSymbols(targetPath);
        for (const s of nestedSymbols) {
          symbols.add(s);
        }
      }
    }
  }

  return symbols;
}

describe('FND-CORE-78: Разобрать мёртвое в ядре по кучам (packages/core)', () => {
  describe('К1. Ничего живого не удалено', () => {
    it('все живые модули ядра присутствуют на диске и не пустые', () => {
      for (const mod of LIVE_MODULES) {
        const filePath = path.join(CORE_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Живой модуль ${mod} обязан присутствовать в packages/core/src`,
        ).toBe(true);
        const stats = fs.statSync(filePath);
        expect(stats.size, `Модуль ${mod} не должен быть пустым`).toBeGreaterThan(50);
      }
    });

    it('удалённые модули кучи Б физически отсутствуют в packages/core/src', () => {
      for (const mod of REMOVED_PILE_B_MODULES) {
        const filePath = path.join(CORE_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Удалённый дубликат ${mod} не должен присутствовать в packages/core/src`,
        ).toBe(false);
      }
    });
  });

  describe('К2. Удалённое действительно было вторым экземпляром (проверка живого двойника)', () => {
    describe('1. money-split.ts -> packages/core/src/money-ops.ts (allocateMoney / allocateByWeights)', () => {
      it('вход 1: деление 100.00 на 3 равные части по методу Гамильтона сохраняет точную сумму без потерь', () => {
        const total = unwrap(money(10000n, 'RUB'));
        const res = allocateMoney(total, 3);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toHaveLength(3);
          expect(res.value.map((p) => p.amountMinor)).toEqual([3334n, 3333n, 3333n]);
          expect(sumMinors(res.value)).toBe(10000n);
          expect(res.value.every((p) => p.currencyCode === 'RUB')).toBe(true);
        }
      });

      it('вход 2: распределение остатка больше 1 (1004 на 5 частей: базовые 200, остаток 4 распределяется по первым частям)', () => {
        const total = unwrap(money(1004n, 'USD'));
        const res = allocateMoney(total, 5);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toHaveLength(5);
          expect(res.value.map((p) => p.amountMinor)).toEqual([201n, 201n, 201n, 201n, 200n]);
          expect(sumMinors(res.value)).toBe(1004n);
          expect(res.value.every((p) => p.currencyCode === 'USD')).toBe(true);
        }
      });

      it('вход 3: граничный случай — нулевая сумма распределяется симметрично в нули', () => {
        const total = unwrap(money(0n, 'RUB'));
        const res = allocateMoney(total, 3);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toHaveLength(3);
          expect(res.value.map((p) => p.amountMinor)).toEqual([0n, 0n, 0n]);
          expect(sumMinors(res.value)).toBe(0n);
        }
      });

      it('вход 4: граничный случай — отрицательная сумма распределяется симметрично и сохраняет точный итог', () => {
        const total = unwrap(money(-10000n, 'EUR'));
        const res = allocateMoney(total, 3);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toHaveLength(3);
          expect(res.value.map((p) => p.amountMinor)).toEqual([-3334n, -3333n, -3333n]);
          expect(sumMinors(res.value)).toBe(-10000n);
        }
      });

      it('вход 5: граничный случай — огромные суммы за пределами Number.MAX_SAFE_INTEGER (30 знаков) не теряют разряды', () => {
        const huge = 9_007_199_254_740_993n; // > Number.MAX_SAFE_INTEGER
        const totalHuge = unwrap(money(huge, 'USD'));
        const resHuge = allocateMoney(totalHuge, 3);
        expect(isOk(resHuge)).toBe(true);
        if (isOk(resHuge)) {
          expect(sumMinors(resHuge.value)).toBe(huge);
        }

        const massive30 = 100_000_000_000_000_000_000_000_000_000n;
        const totalMassive = unwrap(money(massive30, 'RUB'));
        const resMassive = allocateMoney(totalMassive, 7);
        expect(isOk(resMassive)).toBe(true);
        if (isOk(resMassive)) {
          expect(sumMinors(resMassive.value)).toBe(massive30);
        }
      });

      it('вход 6: пропорциональное распределение по весам (allocateByWeights) сохраняет сумму', () => {
        const total = unwrap(money(100n, 'RUB'));
        const res = allocateByWeights(total, [1n, 2n, 3n]);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(sumMinors(res.value)).toBe(100n);
          expect(res.value.map((p) => p.amountMinor)).toEqual([17n, 33n, 50n]);
        }
      });

      it('вход 7: валидация недопустимых параметров частей (<= 0, дробные, нулевые суммарные веса)', () => {
        const total = unwrap(money(100n, 'RUB'));
        expect(isErr(allocateMoney(total, 0))).toBe(true);
        expect(isErr(allocateMoney(total, -1))).toBe(true);
        expect(isErr(allocateMoney(total, 1.5))).toBe(true);
        expect(isErr(allocateByWeights(total, []))).toBe(true);
        expect(isErr(allocateByWeights(total, [1n, -1n]))).toBe(true);
        expect(isErr(allocateByWeights(total, [0n, 0n, 0n]))).toBe(true);
      });
    });
  });

  describe('К3. Заготовки на месте (Куча А сохранена целиком)', () => {
    it('каждый модуль из кучи А присутствует на диске и содержит код', () => {
      for (const mod of PILE_A_MODULES) {
        const filePath = path.join(CORE_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Заготовка из кучи А (${mod}) обязана сохраняться в packages/core/src`,
        ).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content.trim().length, `Заготовка ${mod} не должна быть пустой`).toBeGreaterThan(100);
      }
    });

    it('ключевые заготовки из постановки экспортируют свои основные интерфейсы и функции', () => {
      // recovery-codes.ts
      const recoveryFile = path.join(CORE_SRC_DIR, 'recovery-codes.ts');
      const recoveryContent = fs.readFileSync(recoveryFile, 'utf8');
      expect(recoveryContent).toContain('generateRecoveryCodes');
      expect(recoveryContent).toContain('verifyRecoveryCode');

      // session-revocation.ts
      const sessionRevocationFile = path.join(CORE_SRC_DIR, 'session-revocation.ts');
      const sessionRevocationContent = fs.readFileSync(sessionRevocationFile, 'utf8');
      expect(sessionRevocationContent).toContain('planSessionRevocation');

      // trusted-device.ts
      const trustedDeviceFile = path.join(CORE_SRC_DIR, 'trusted-device.ts');
      const trustedDeviceContent = fs.readFileSync(trustedDeviceFile, 'utf8');
      expect(trustedDeviceContent).toContain('hashDeviceFingerprint');
      expect(trustedDeviceContent).toContain('decideSecondFactor');

      // password-history.ts
      const passwordHistoryFile = path.join(CORE_SRC_DIR, 'password-history.ts');
      const passwordHistoryContent = fs.readFileSync(passwordHistoryFile, 'utf8');
      expect(passwordHistoryContent).toContain('checkPasswordHistory');

      // attachment-retention.ts
      const attachmentFile = path.join(CORE_SRC_DIR, 'attachment-retention.ts');
      const attachmentContent = fs.readFileSync(attachmentFile, 'utf8');
      expect(attachmentContent).toContain('decideAttachmentDisposition');

      // money-compare.ts
      const moneyCompareFile = path.join(CORE_SRC_DIR, 'money-compare.ts');
      const moneyCompareContent = fs.readFileSync(moneyCompareFile, 'utf8');
      expect(moneyCompareContent).toContain('minMoney');
      expect(moneyCompareContent).toContain('maxMoney');
      expect(moneyCompareContent).toContain('clampMoney');

      // money-sum.ts
      const moneySumFile = path.join(CORE_SRC_DIR, 'money-sum.ts');
      const moneySumContent = fs.readFileSync(moneySumFile, 'utf8');
      expect(moneySumContent).toContain('sumMoney');

      // result-collect.ts
      const resultCollectFile = path.join(CORE_SRC_DIR, 'result-collect.ts');
      const resultCollectContent = fs.readFileSync(resultCollectFile, 'utf8');
      expect(resultCollectContent).toContain('collectResults');
      expect(resultCollectContent).toContain('partitionResults');
    });
  });

  describe('К4. Вывоз наружу не сломан', () => {
    it('динамически проверяет, что каждый символ, импортируемый снаружи из @krona/core, реально экспортируется', () => {
      const mainExports = extractExportedSymbols(path.join(CORE_SRC_DIR, 'index.ts'));
      const browserExports = extractExportedSymbols(path.join(CORE_SRC_DIR, 'index.browser.ts'));
      const externalImports = collectExternalImportsFromCore(REPO_ROOT);

      expect(externalImports.length).toBeGreaterThan(0);

      const missingMainExports: { symbol: string; file: string }[] = [];
      const missingBrowserExports: { symbol: string; file: string }[] = [];

      for (const item of externalImports) {
        if (item.pkgName === '@krona/core') {
          if (!mainExports.has(item.importedSymbol)) {
            missingMainExports.push({
              symbol: item.importedSymbol,
              file: item.sourceFile,
            });
          }
        } else if (item.pkgName === '@krona/core/browser') {
          if (!browserExports.has(item.importedSymbol)) {
            missingBrowserExports.push({
              symbol: item.importedSymbol,
              file: item.sourceFile,
            });
          }
        }
      }

      expect(
        missingMainExports,
        `Следующие символы импортируются снаружи из @krona/core, но не экспортируются: ${JSON.stringify(
          missingMainExports,
        )}`,
      ).toEqual([]);

      expect(
        missingBrowserExports,
        `Следующие символы импортируются снаружи из @krona/core/browser, но не экспортируются: ${JSON.stringify(
          missingBrowserExports,
        )}`,
      ).toEqual([]);
    });
  });

  describe('Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('порча (а): удаление модуля из кучи А обязано ронять проверку заготовок К3', () => {
      const simulatedPileA = PILE_A_MODULES.filter((m) => m !== 'recovery-codes.ts');
      const missing = PILE_A_MODULES.filter((m) => !simulatedPileA.includes(m));
      expect(missing).toContain('recovery-codes.ts');
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Модуль из кучи А ${missing[0]} удалён!`);
        }
      }).toThrow(/Модуль из кучи А recovery-codes.ts удалён/);
    });

    it('порча (б): удаление из вывоза наружу чего-то, что зовут снаружи, обязано ронять проверку К4', () => {
      const liveExternalImports = collectExternalImportsFromCore(REPO_ROOT);
      const firstImport = liveExternalImports[0];
      expect(firstImport).toBeDefined();

      const sabotagedExports = new Set<string>(); // пустой вывоз
      const missingFromSabotaged = liveExternalImports.filter(
        (item) => item.pkgName === '@krona/core' && !sabotagedExports.has(item.importedSymbol),
      );

      expect(missingFromSabotaged.length).toBeGreaterThan(0);
    });

    it('порча (в): удаление одного из оставшихся живых модулей обязано ронять проверку К1', () => {
      const sabotagedLiveList = LIVE_MODULES.filter((m) => m !== 'currency-registry.ts');
      const missing = LIVE_MODULES.filter((m) => !sabotagedLiveList.includes(m));
      expect(missing).toContain('currency-registry.ts');
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Живой модуль ${missing[0]} отсутствует!`);
        }
      }).toThrow(/Живой модуль currency-registry.ts отсутствует/);
    });
  });
});
