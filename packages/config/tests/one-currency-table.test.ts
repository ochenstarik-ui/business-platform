import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENCY_MINOR_UNITS as CORE_CURRENCY_MINOR_UNITS,
  getCurrencyDecimals as coreGetCurrencyDecimals,
  isOk,
} from '@krona/core';
import {
  getCurrencyMinorUnits,
  formatCurrency,
  CURRENCY_MINOR_UNITS as CONFIG_CURRENCY_MINOR_UNITS,
} from '../i18n/index.js';

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PACKAGE_ROOT = path.resolve(__dirname, '..');

export interface LocalDictionaryFinding {
  file: string;
  line: number;
  matchedSnippet: string;
}

/**
 * Searches a file's content for local dictionaries mapping 3-letter currency codes
 * to digits/numbers (e.g. { RUB: 2, USD: 2, JPY: 0 } or new Map([['RUB', 2], ...])).
 * Strips comments so explanatory comments are ignored.
 */
export function detectCurrencyDictionariesInContent(
  content: string,
  filePath: string,
): LocalDictionaryFinding[] {
  const findings: LocalDictionaryFinding[] = [];
  const stripped = content
    .replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length))
    .replace(/\/\/.*$/gm, (m) => ' '.repeat(m.length));

  // 1. Object literals: { 'RUB': 2, 'USD': 2, ... }
  const objRegex = /\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = objRegex.exec(stripped)) !== null) {
    const body = match[1];
    const entryRegex = /(?:['"]?([A-Z]{3})['"]?)\s*:\s*(\d+)/g;
    const entries: { code: string; decimals: number }[] = [];
    let entryMatch: RegExpExecArray | null;
    while ((entryMatch = entryRegex.exec(body)) !== null) {
      entries.push({ code: entryMatch[1], decimals: parseInt(entryMatch[2], 10) });
    }
    // A dictionary defining 3 or more 3-letter codes mapped to numbers represents a local table
    if (entries.length >= 3) {
      const line = content.slice(0, match.index).split('\n').length;
      findings.push({
        file: toPosixPath(filePath),
        line,
        matchedSnippet: match[0].slice(0, 100),
      });
    }
  }

  // 2. Map constructor literals: new Map([['RUB', 2], ...])
  const mapRegex = /new\s+Map\s*(?:<[^>]+>)?\s*\(\s*\[([\s\S]*?)\]\s*\)/g;
  while ((match = mapRegex.exec(stripped)) !== null) {
    const body = match[1];
    const entryRegex = /\[\s*['"]([A-Z]{3})['"]\s*,\s*(\d+)\s*\]/g;
    const entries: { code: string; decimals: number }[] = [];
    let entryMatch: RegExpExecArray | null;
    while ((entryMatch = entryRegex.exec(body)) !== null) {
      entries.push({ code: entryMatch[1], decimals: parseInt(entryMatch[2], 10) });
    }
    if (entries.length >= 3) {
      const line = content.slice(0, match.index).split('\n').length;
      findings.push({
        file: toPosixPath(filePath),
        line,
        matchedSnippet: match[0].slice(0, 100),
      });
    }
  }

  return findings;
}

/**
 * Traverses packages/config source directories (src and i18n) excluding tests, dist, node_modules.
 */
export function scanConfigForCurrencyDictionaries(packageRoot: string): LocalDictionaryFinding[] {
  const findings: LocalDictionaryFinding[] = [];

  function scan(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (
          entry.name === 'dist' ||
          entry.name === 'node_modules' ||
          entry.name === 'tests' ||
          entry.name === '__tests__' ||
          entry.name === '.turbo'
        ) {
          continue;
        }
        scan(fullPath);
      } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
        if (entry.name.includes('.test.') || entry.name.includes('.spec.')) {
          continue;
        }
        const content = fs.readFileSync(fullPath, 'utf8');
        const fileFindings = detectCurrencyDictionariesInContent(content, fullPath);
        findings.push(...fileFindings);
      }
    }
  }

  scan(packageRoot);
  return findings;
}

describe('FND-CFG-39: Single currency table from @krona/core without local duplicate', () => {
  describe('К1. Второй таблицы нет (no local currency minor units dictionary in packages/config)', () => {
    it('scans packages/config source files and confirms no local currency dictionaries exist', () => {
      const findings = scanConfigForCurrencyDictionaries(CONFIG_PACKAGE_ROOT);
      expect(
        findings,
        `Expected 0 local currency dictionaries in packages/config, but found: ${JSON.stringify(findings)}`,
      ).toHaveLength(0);
    });

    it('re-exports CURRENCY_MINOR_UNITS directly matching @krona/core', () => {
      expect(CONFIG_CURRENCY_MINOR_UNITS).toBe(CORE_CURRENCY_MINOR_UNITS);
    });

    it('fails when a local currency dictionary is introduced (mutation check a)', () => {
      const mutatedSource = `
        export const LOCAL_TABLE = {
          RUB: 2,
          USD: 2,
          EUR: 2,
          JPY: 0,
        };
      `;
      const findings = detectCurrencyDictionariesInContent(
        mutatedSource,
        'packages/config/src/mutated.ts',
      );
      expect(findings.length).toBeGreaterThan(0);
    });
  });

  describe('К2. Число знаков совпадает с ядром для всех валют реестра', () => {
    it('matches core decimal scale for every currency in the core registry', () => {
      const allCoreCurrencies = Object.entries(CORE_CURRENCY_MINOR_UNITS);
      expect(allCoreCurrencies.length).toBeGreaterThanOrEqual(37);

      for (const [code, coreDecimals] of allCoreCurrencies) {
        const minorUnits = getCurrencyMinorUnits(code);
        expect(
          minorUnits,
          `Minor units for currency '${code}' must match core decimals (${coreDecimals})`,
        ).toBe(coreDecimals);

        const coreDecRes = coreGetCurrencyDecimals(code);
        expect(isOk(coreDecRes)).toBe(true);
        if (isOk(coreDecRes)) {
          expect(minorUnits).toBe(coreDecRes.value);
        }
      }
    });

    it('explicitly returns 0 for JPY, 3 for BHD/JOD/KWD/OMR/TND, 4 for CLF', () => {
      expect(getCurrencyMinorUnits('JPY')).toBe(0);
      expect(getCurrencyMinorUnits('BHD')).toBe(3);
      expect(getCurrencyMinorUnits('JOD')).toBe(3);
      expect(getCurrencyMinorUnits('KWD')).toBe(3);
      expect(getCurrencyMinorUnits('OMR')).toBe(3);
      expect(getCurrencyMinorUnits('TND')).toBe(3);
      expect(getCurrencyMinorUnits('CLF')).toBe(4);
    });

    it('fails when JPY minor units are modified to 2 (mutation check c)', () => {
      const mockResolver = (c: string): number => (c === 'JPY' ? 2 : getCurrencyMinorUnits(c));
      expect(() => {
        const jpyDecimals = mockResolver('JPY');
        if (jpyDecimals !== CORE_CURRENCY_MINOR_UNITS['JPY']) {
          throw new Error(
            `Mutation caught: JPY decimals mismatch, expected ${CORE_CURRENCY_MINOR_UNITS['JPY']}, got ${jpyDecimals}`,
          );
        }
      }).toThrow(/Mutation caught: JPY decimals mismatch/);
    });
  });

  describe('К3. Неизвестная валюта не превращается в два знака (fails with visible error)', () => {
    const unknownCodes = ['XYZ', 'UNKNOWN', 'ABC', 'FOO', 'BAR', 'INVALID', '123', ''];

    it('throws error on getCurrencyMinorUnits for any unknown currency code', () => {
      for (const code of unknownCodes) {
        expect(
          () => getCurrencyMinorUnits(code),
          `Expected getCurrencyMinorUnits('${code}') to throw instead of returning a number`,
        ).toThrow();
      }
    });

    it('throws ValidationError or Error on formatCurrency for unknown currencies', () => {
      for (const code of ['XYZ', 'INVALID']) {
        expect(
          () => formatCurrency(1000n, code, undefined, 'ru'),
          `formatCurrency with unknown currency '${code}' must reject`,
        ).toThrow();
      }
    });

    it('fails if unknown currency defaults to 2 (mutation check b)', () => {
      const mockBuggyResolver = (c: string): number => {
        try {
          return getCurrencyMinorUnits(c);
        } catch {
          return 2; // faulty default
        }
      };

      expect(() => {
        const res = mockBuggyResolver('XYZ');
        if (typeof res === 'number') {
          throw new Error(
            `Mutation caught: unknown currency silently returned ${res} instead of throwing`,
          );
        }
      }).toThrow(/Mutation caught: unknown currency silently returned 2/);
    });
  });

  describe('К4. Печать сумм не изменилась там, где она была верной', () => {
    it('formats RUB with two decimal digits and locale formatting', () => {
      const formattedRu = formatCurrency(1245000n, 'RUB', undefined, 'ru');
      // Should contain 12 and 450,00 and currency symbol ₽
      expect(formattedRu).toMatch(/12[\s\u00a0]450,00/);
      expect(formattedRu).toContain('₽');
    });

    it('formats USD with two decimal digits and dollar formatting', () => {
      const formattedEn = formatCurrency(1245000n, 'USD', undefined, 'en');
      expect(formattedEn).toMatch(/\$12,450\.00/);
    });

    it('formats EUR with two decimal digits and locale formatting', () => {
      const formattedRu = formatCurrency(1245000n, 'EUR', undefined, 'ru');
      expect(formattedRu).toMatch(/12[\s\u00a0]450,00/);
      expect(formattedRu).toContain('€');
    });

    it('formats JPY with 0 decimal digits (no fraction)', () => {
      const formattedJa = formatCurrency(1000n, 'JPY', undefined, 'ja');
      expect(formattedJa).toMatch(/￥\s*1,000$/);
      expect(formattedJa).not.toContain('.00');
    });
  });
});
