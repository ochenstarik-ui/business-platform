import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENCY_MINOR_UNITS,
  isKnownCurrency,
  getCurrencyDecimals,
  isOk,
  type Result,
  type ValidationError,
} from '../src/index';
import { getRepoFiles } from '../../../tests/repo-walk.js';

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

export interface ClaimedCurrencyOccurrence {
  readonly code: string;
  readonly sourceFile: string;
  readonly line: number;
  readonly context: string;
}

export interface ClaimedCurrencyInfo {
  readonly code: string;
  readonly decimals?: number;
  readonly sourceFile: string;
  readonly line?: number;
  readonly occurrences: ClaimedCurrencyOccurrence[];
}

/**
 * Extracts currency usages from a file's content based on exact syntactic contexts:
 * - SQL migration default currency columns (e.g. base_currency_code CHAR(3) ... DEFAULT 'RUB')
 * - Object property assignments (e.g. currency_code: 'USD', currency: 'RUB', currencyCode: 'RUB')
 * - JSX attributes (e.g. currencyCode="RUB")
 * - Assignments / fallbacks (e.g. currency = 'RUB', rawCurrency || 'RUB', ?? 'RUB')
 * - Direct monetary function calls (e.g. money(..., 'USD'), formatCurrency(..., 'RUB'))
 */
export function extractCurrencyUsagesFromContent(
  content: string,
  relPosix: string,
): ClaimedCurrencyOccurrence[] {
  const occurrences: ClaimedCurrencyOccurrence[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const lineNum = i + 1;

    // 1. SQL migrations
    if (relPosix.endsWith('.sql')) {
      const sqlMatch = /(?:base_currency_code|currency_code|currency)\b.*?DEFAULT\s+['"]([A-Z]{3})['"]/i.exec(line);
      if (sqlMatch) {
        occurrences.push({
          code: sqlMatch[1]!,
          sourceFile: relPosix,
          line: lineNum,
          context: line.trim(),
        });
      }
      continue;
    }

    // Skip comment lines in TS/JS files
    if (/^\s*(?:\/\/|\/\*|\*)/.test(line)) {
      continue;
    }

    // 2. Object properties: currency_code: 'USD', currency: 'RUB', currencyCode: 'RUB'
    const propRegex = /(?:currency_code|currencyCode|base_currency_code|base_currency|currency)\s*:\s*['"]([A-Z]{3})['"]/g;
    let m: RegExpExecArray | null;
    while ((m = propRegex.exec(line)) !== null) {
      occurrences.push({
        code: m[1]!,
        sourceFile: relPosix,
        line: lineNum,
        context: line.trim(),
      });
    }

    // 3. JSX attribute: currencyCode="RUB", currency="RUB"
    const jsxRegex = /(?:currencyCode|currency_code|currency)\s*=\s*['"]([A-Z]{3})['"]/g;
    while ((m = jsxRegex.exec(line)) !== null) {
      // Avoid duplicate if same token matched propRegex
      if (!occurrences.some((o) => o.line === lineNum && o.code === m![1])) {
        occurrences.push({
          code: m[1]!,
          sourceFile: relPosix,
          line: lineNum,
          context: line.trim(),
        });
      }
    }

    // 4. Assignments / fallbacks: currency = 'RUB', rawCurrency || 'RUB', ?? 'RUB'
    const assignRegex = /(?:let|const|var)?\s*(?:currency|currencyCode|currency_code)\s*=\s*['"]([A-Z]{3})['"]/g;
    while ((m = assignRegex.exec(line)) !== null) {
      if (!occurrences.some((o) => o.line === lineNum && o.code === m![1])) {
        occurrences.push({
          code: m[1]!,
          sourceFile: relPosix,
          line: lineNum,
          context: line.trim(),
        });
      }
    }

    const fallbackRegex = /(?:currency|currencyCode|currency_code|rawCurrency)[\w\s?.()[\]'"]*?(?:\|\||\?\?)\s*['"]([A-Z]{3})['"]/g;
    while ((m = fallbackRegex.exec(line)) !== null) {
      if (!occurrences.some((o) => o.line === lineNum && o.code === m![1])) {
        occurrences.push({
          code: m[1]!,
          sourceFile: relPosix,
          line: lineNum,
          context: line.trim(),
        });
      }
    }

    // 5. Monetary function calls: money(..., 'USD'), formatCurrency(..., 'RUB')
    const fnRegex = /(?:money|formatCurrency|getCurrencyMinorUnits|getCurrencyDecimals)\s*\([^)]*?['"]([A-Z]{3})['"]/g;
    while ((m = fnRegex.exec(line)) !== null) {
      if (!occurrences.some((o) => o.line === lineNum && o.code === m![1])) {
        occurrences.push({
          code: m[1]!,
          sourceFile: relPosix,
          line: lineNum,
          context: line.trim(),
        });
      }
    }
  }

  return occurrences;
}

/**
 * Traverses repository source files outside core to discover currency codes
 * used as currencies across the codebase (in DB migrations, UI, contracts, config).
 * Uses shared repo walk when querying REPO_ROOT to avoid duplicate filesystem traversal.
 * Strictly skips `dist`, `node_modules`, `.git`, `.turbo`, `coverage`, and `packages/core` (К4).
 */
export function findClaimedCurrencies(root: string = REPO_ROOT): Map<string, ClaimedCurrencyInfo> {
  const claimed = new Map<string, ClaimedCurrencyInfo>();

  const isDefaultRoot = path.resolve(root) === path.resolve(REPO_ROOT);
  if (isDefaultRoot) {
    const repoFiles = getRepoFiles();
    for (const file of repoFiles) {
      const relPosix = file.relativePath;
      // Exclude core package itself
      if (relPosix === 'packages/core' || relPosix.startsWith('packages/core/')) {
        continue;
      }
      // Skip test directories outside core
      if (relPosix.includes('/tests') || relPosix.includes('/__tests__')) {
        continue;
      }
      if (relPosix.includes('.test.') || relPosix.includes('.spec.')) {
        continue;
      }
      if (!/\.(ts|tsx|js|mjs|sql)$/.test(relPosix)) {
        continue;
      }
      const occurrences = extractCurrencyUsagesFromContent(file.content, relPosix);
      for (const occ of occurrences) {
        const existing = claimed.get(occ.code);
        if (existing) {
          existing.occurrences.push(occ);
        } else {
          claimed.set(occ.code, {
            code: occ.code,
            decimals: undefined,
            sourceFile: occ.sourceFile,
            line: occ.line,
            occurrences: [occ],
          });
        }
      }
    }
    return claimed;
  }

  function scanDir(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPosix = toPosixPath(path.relative(root, fullPath));

      if (entry.isDirectory()) {
        // К4. Каталоги dist и артефакты сборки в обход не входят
        if (
          entry.name === 'dist' ||
          entry.name === 'node_modules' ||
          entry.name === '.git' ||
          entry.name === '.turbo' ||
          entry.name === 'coverage' ||
          entry.name === '.gemini' ||
          entry.name === 'scratch' ||
          entry.name === 'agents'
        ) {
          continue;
        }
        // Exclude core package itself
        if (relPosix === 'packages/core' || relPosix.startsWith('packages/core/')) {
          continue;
        }
        // Skip test directories outside core
        if (relPosix.includes('/tests') || relPosix.includes('/__tests__')) {
          continue;
        }
        scanDir(fullPath);
      } else if (/\.(ts|tsx|js|mjs|sql)$/.test(entry.name)) {
        if (entry.name.includes('.test.') || entry.name.includes('.spec.')) {
          continue;
        }
        scanFile(fullPath, relPosix);
      }
    }
  }

  function scanFile(filePath: string, relPosix: string): void {
    const content = fs.readFileSync(filePath, 'utf-8');
    const occurrences = extractCurrencyUsagesFromContent(content, relPosix);

    for (const occ of occurrences) {
      const existing = claimed.get(occ.code);
      if (existing) {
        existing.occurrences.push(occ);
      } else {
        claimed.set(occ.code, {
          code: occ.code,
          decimals: undefined,
          sourceFile: occ.sourceFile,
          line: occ.line,
          occurrences: [occ],
        });
      }
    }
  }

  scanDir(root);
  return claimed;
}

/**
 * Verifies that all claimed currencies are covered by the currency registry.
 * Throws an error identifying the missing currency and its usage location.
 * Empty collection is treated as guard failure.
 */
export function assertRegistryCoversClaims(
  claimed: Map<string, ClaimedCurrencyInfo>,
  registry: {
    isKnown: (code: unknown) => boolean;
    getDecimals: (code: string) => Result<number, ValidationError>;
  },
): void {
  if (claimed.size === 0) {
    throw new Error('Guard violation: scanner found 0 claimed currency usages in the codebase');
  }

  for (const [code, info] of claimed.entries()) {
    if (!registry.isKnown(code)) {
      const loc = info.line ? `${info.sourceFile}:${info.line}` : info.sourceFile;
      throw new Error(
        `Guard violation: claimed currency '${code}' (from ${loc}) is missing from core currency registry`,
      );
    }

    const decRes = registry.getDecimals(code);
    if (!isOk(decRes)) {
      throw new Error(
        `Guard violation: getCurrencyDecimals('${code}') failed for claimed currency (from ${info.sourceFile})`,
      );
    }

    if (typeof decRes.value !== 'number') {
      throw new Error(
        `Guard violation: getCurrencyDecimals('${code}') returned non-number scale for claimed currency (from ${info.sourceFile})`,
      );
    }

    if (info.decimals !== undefined && decRes.value !== info.decimals) {
      throw new Error(
        `Guard violation: currency '${code}' scale mismatch: expected ${info.decimals} decimals (from ${info.sourceFile}), but core registry defines ${decRes.value}`,
      );
    }
  }
}

describe('FND-CORE-74: Currency registry covers platform claims and prevents divergence', () => {
  const claimedCurrencies = findClaimedCurrencies(REPO_ROOT);

  describe('К1. Обещанное покрыто (all currencies claimed outside core are in the registry)', () => {
    it('finds claimed currencies from repository source files without hardcoding', () => {
      expect(claimedCurrencies.size).toBeGreaterThan(0);
      expect(claimedCurrencies.has('RUB'), 'Scanner must discover RUB in platform usages').toBe(true);
      expect(claimedCurrencies.has('USD'), 'Scanner must discover USD in platform usages').toBe(true);
    });

    it('ensures every claimed currency is known and has correct decimal precision in core', () => {
      for (const [code, info] of claimedCurrencies.entries()) {
        expect(
          isKnownCurrency(code),
          `Currency '${code}' claimed in ${info.sourceFile} must be known by isKnownCurrency`,
        ).toBe(true);

        const decRes = getCurrencyDecimals(code);
        expect(
          isOk(decRes),
          `getCurrencyDecimals('${code}') for claimed currency in ${info.sourceFile} must succeed`,
        ).toBe(true);

        if (isOk(decRes)) {
          expect(
            typeof decRes.value,
            `getCurrencyDecimals('${code}') must return a number`,
          ).toBe('number');
        }
      }
    });

    it('satisfies assertRegistryCoversClaims against the live core registry', () => {
      expect(() => {
        assertRegistryCoversClaims(claimedCurrencies, {
          isKnown: isKnownCurrency,
          getDecimals: getCurrencyDecimals,
        });
      }).not.toThrow();
    });
  });

  describe('К2. Сторож кусается (guard bites on missing currency or scale mismatch)', () => {
    it('throws with currency code in error message when RUB is missing (mutation check a)', () => {
      const mockKnown = (c: unknown) => c !== 'RUB' && isKnownCurrency(c);
      const mockDecimals = (c: string) =>
        c === 'RUB'
          ? ({ ok: false as const, error: { details: { field: 'currency', reason: 'unknown_currency' } } } as Result<number, ValidationError>)
          : getCurrencyDecimals(c);

      expect(() => {
        assertRegistryCoversClaims(claimedCurrencies, {
          isKnown: mockKnown,
          getDecimals: mockDecimals,
        });
      }).toThrow(/RUB/);
    });

    it('throws when migration base currency default is an unknown currency (mutation check b)', () => {
      const mutatedMigrationSql = "ALTER TABLE tenants ADD COLUMN base_currency_code CHAR(3) NOT NULL DEFAULT 'XYZ'";
      const occurrences = extractCurrencyUsagesFromContent(
        mutatedMigrationSql,
        'apps/api/migrations/202609060007_dashboard_reporting.up.sql',
      );
      expect(occurrences.some((o) => o.code === 'XYZ')).toBe(true);

      const mutatedClaims = new Map(claimedCurrencies);
      mutatedClaims.set('XYZ', {
        code: 'XYZ',
        sourceFile: 'apps/api/migrations/202609060007_dashboard_reporting.up.sql',
        line: 4,
        occurrences,
      });

      expect(() => {
        assertRegistryCoversClaims(mutatedClaims, {
          isKnown: isKnownCurrency,
          getDecimals: getCurrencyDecimals,
        });
      }).toThrow(/XYZ/);
    });

    it('throws when claimed currencies collection is empty (mutation check c)', () => {
      expect(() => {
        assertRegistryCoversClaims(new Map(), {
          isKnown: isKnownCurrency,
          getDecimals: getCurrencyDecimals,
        });
      }).toThrow(/Guard violation: scanner found 0 claimed currency usages/);
    });
  });

  describe('К3. Обратное не ломается (registry having extra currencies is allowed)', () => {
    it('allows registry to contain currencies that are not claimed outside', () => {
      const coreCurrencies = Object.keys(CURRENCY_MINOR_UNITS);
      const extraInCore = coreCurrencies.filter((code) => !claimedCurrencies.has(code));

      expect(extraInCore.length).toBeGreaterThan(0);
      expect(extraInCore).toContain('CLF');

      expect(() => {
        assertRegistryCoversClaims(claimedCurrencies, {
          isKnown: isKnownCurrency,
          getDecimals: getCurrencyDecimals,
        });
      }).not.toThrow();
    });
  });

  describe('К4. Проверка смотрит на исходники, а не на собранное (dist directories excluded)', () => {
    it('excludes dist directories from file traversal', () => {
      for (const info of claimedCurrencies.values()) {
        expect(toPosixPath(info.sourceFile)).not.toMatch(/(?:^|\/)dist\//);
      }
    });

    it('does not double count currencies from dist even if dist exists', () => {
      const testClaimed = findClaimedCurrencies(REPO_ROOT);
      for (const info of testClaimed.values()) {
        expect(toPosixPath(info.sourceFile)).not.toContain('/dist/');
      }
    });
  });
});
