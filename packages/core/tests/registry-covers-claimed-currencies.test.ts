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

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

export interface ClaimedCurrencyInfo {
  readonly code: string;
  readonly decimals?: number;
  readonly sourceFile: string;
}

/**
 * Traverses repository source files outside core to discover currency codes
 * that the platform claims to support (e.g. in config, i18n, settings, translations).
 * Strictly skips `dist`, `node_modules`, `.git`, `.turbo`, `coverage`, and `packages/core` (К4).
 */
export function findClaimedCurrencies(root: string): Map<string, ClaimedCurrencyInfo> {
  const claimed = new Map<string, ClaimedCurrencyInfo>();

  function scanDir(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPosix = toPosixPath(path.relative(root, fullPath));

      if (entry.isDirectory()) {
        // К4. Проверка смотрит на исходники, а не на собранное. Каталоги dist в обход не входят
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
        // Exclude core package itself (we are auditing external commitments against core)
        if (relPosix === 'packages/core' || relPosix.startsWith('packages/core/')) {
          continue;
        }
        scanDir(fullPath);
      } else if (/\.(ts|tsx|js|mjs|json|yaml|yml)$/.test(entry.name)) {
        // Skip test files outside core that might define synthetic mock currencies
        if (
          relPosix.includes('/tests/') ||
          relPosix.includes('/__tests__/') ||
          relPosix.includes('.test.') ||
          relPosix.includes('.spec.')
        ) {
          continue;
        }
        scanFile(fullPath, relPosix);
      }
    }
  }

  function scanFile(filePath: string, relPosix: string): void {
    const content = fs.readFileSync(filePath, 'utf-8');

    // 1. Currency minor unit / decimals dictionary objects:
    // e.g. CURRENCY_MINOR_UNITS = { RUB: 2, AMD: 2, ... }
    const dictRegex =
      /(?:CURRENCY_MINOR_UNITS|CURRENCY_DECIMALS|SUPPORTED_CURRENCIES)\s*(?::\s*[^=]+)?=\s*\{([^}]+)\}/gs;
    let match: RegExpExecArray | null;
    while ((match = dictRegex.exec(content)) !== null) {
      const body = match[1];
      const entryRegex = /(?:['"]?([A-Z]{3})['"]?)\s*:\s*(\d+)/g;
      let entryMatch: RegExpExecArray | null;
      while ((entryMatch = entryRegex.exec(body)) !== null) {
        const code = entryMatch[1];
        const decimals = parseInt(entryMatch[2], 10);
        claimed.set(code, {
          code,
          decimals,
          sourceFile: relPosix,
        });
      }
    }

    // 2. Arrays of supported currency codes:
    // e.g. SUPPORTED_CURRENCIES = ['RUB', 'USD', 'AMD', ...]
    const arrRegex =
      /(?:SUPPORTED_CURRENCIES|ALLOWED_CURRENCIES|KNOWN_CURRENCIES|AVAILABLE_CURRENCIES)\s*(?::\s*[^=]+)?=\s*\[([^\]]+)\]/gs;
    while ((match = arrRegex.exec(content)) !== null) {
      const body = match[1];
      const codeRegex = /['"]([A-Z]{3})['"]/g;
      let codeMatch: RegExpExecArray | null;
      while ((codeMatch = codeRegex.exec(body)) !== null) {
        const code = codeMatch[1];
        if (!claimed.has(code)) {
          claimed.set(code, {
            code,
            decimals: undefined,
            sourceFile: relPosix,
          });
        }
      }
    }

    // 3. JSON declarations with supportedCurrencies array or currency mappings
    if (filePath.endsWith('.json')) {
      try {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed?.supportedCurrencies)) {
          for (const item of parsed.supportedCurrencies) {
            if (typeof item === 'string' && /^[A-Z]{3}$/.test(item) && !claimed.has(item)) {
              claimed.set(item, { code: item, decimals: undefined, sourceFile: relPosix });
            }
          }
        }
        if (parsed?.currencies && typeof parsed.currencies === 'object') {
          for (const key of Object.keys(parsed.currencies)) {
            if (/^[A-Z]{3}$/.test(key) && !claimed.has(key)) {
              claimed.set(key, { code: key, decimals: undefined, sourceFile: relPosix });
            }
          }
        }
      } catch {
        // ignore JSON parse errors
      }
    }
  }

  scanDir(root);
  return claimed;
}

/**
 * Verifies that all claimed currencies are covered by the currency registry
 * and have matching decimals when specified. Throws an error identifying the missing/divergent currency.
 */
export function assertRegistryCoversClaims(
  claimed: Map<string, ClaimedCurrencyInfo>,
  registry: {
    isKnown: (code: unknown) => boolean;
    getDecimals: (code: string) => Result<number, ValidationError>;
  }
): void {
  for (const [code, info] of claimed.entries()) {
    if (!registry.isKnown(code)) {
      throw new Error(
        `Guard violation: claimed currency '${code}' (from ${info.sourceFile}) is missing from core currency registry`
      );
    }

    const decRes = registry.getDecimals(code);
    if (!isOk(decRes)) {
      throw new Error(
        `Guard violation: getCurrencyDecimals('${code}') failed for claimed currency (from ${info.sourceFile})`
      );
    }

    if (typeof decRes.value !== 'number') {
      throw new Error(
        `Guard violation: getCurrencyDecimals('${code}') returned non-number scale for claimed currency (from ${info.sourceFile})`
      );
    }

    if (info.decimals !== undefined && decRes.value !== info.decimals) {
      throw new Error(
        `Guard violation: currency '${code}' scale mismatch: expected ${info.decimals} decimals (from ${info.sourceFile}), but core registry defines ${decRes.value}`
      );
    }
  }
}

describe('FND-CORE-74: Currency registry covers platform claims and prevents divergence', () => {
  const claimedCurrencies = findClaimedCurrencies(REPO_ROOT);

  describe('К1. Обещанное покрыто (all currencies claimed outside core are in the registry)', () => {
    it('finds claimed currencies from repository source files without hardcoding', () => {
      expect(claimedCurrencies.size).toBeGreaterThan(0);
      // Explicitly required by task: AMD, GEL, UZS must be among the claimed currencies discovered
      expect(claimedCurrencies.has('AMD'), 'Scanner must discover AMD from packages/config').toBe(true);
      expect(claimedCurrencies.has('GEL'), 'Scanner must discover GEL from packages/config').toBe(true);
      expect(claimedCurrencies.has('UZS'), 'Scanner must discover UZS from packages/config').toBe(true);
      expect(claimedCurrencies.has('RUB'), 'Scanner must discover RUB from packages/config').toBe(true);
    });

    it('ensures every claimed currency is known and has correct decimal precision in core', () => {
      for (const [code, info] of claimedCurrencies.entries()) {
        expect(
          isKnownCurrency(code),
          `Currency '${code}' claimed in ${info.sourceFile} must be known by isKnownCurrency`
        ).toBe(true);

        const decRes = getCurrencyDecimals(code);
        expect(
          isOk(decRes),
          `getCurrencyDecimals('${code}') for claimed currency in ${info.sourceFile} must succeed`
        ).toBe(true);

        if (isOk(decRes)) {
          expect(
            typeof decRes.value,
            `getCurrencyDecimals('${code}') must return a number`
          ).toBe('number');

          if (info.decimals !== undefined) {
            expect(
              decRes.value,
              `Currency '${code}' scale mismatch: expected ${info.decimals} from ${info.sourceFile}, but core returned ${decRes.value}`
            ).toBe(info.decimals);
          }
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
    it('throws with currency code in error message when GEL is missing (mutation check a)', () => {
      const mockKnown = (c: unknown) => c !== 'GEL' && isKnownCurrency(c);
      const mockDecimals = (c: string) =>
        c === 'GEL'
          ? ({ ok: false as const, error: { details: { field: 'currency', reason: 'unknown_currency' } } } as Result<number, ValidationError>)
          : getCurrencyDecimals(c);

      expect(() => {
        assertRegistryCoversClaims(claimedCurrencies, {
          isKnown: mockKnown,
          getDecimals: mockDecimals,
        });
      }).toThrow(/GEL/);
    });

    it('throws with currency code in error message when RUB is missing (mutation check b)', () => {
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

    it('throws with AMD in error message when AMD decimals are changed to 0 (mutation check c)', () => {
      const mockKnown = (c: unknown) => isKnownCurrency(c);
      const mockDecimals = (c: string) =>
        c === 'AMD'
          ? ({ ok: true as const, value: 0 } as Result<number, ValidationError>)
          : getCurrencyDecimals(c);

      expect(() => {
        assertRegistryCoversClaims(claimedCurrencies, {
          isKnown: mockKnown,
          getDecimals: mockDecimals,
        });
      }).toThrow(/AMD/);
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
        expect(info.sourceFile).not.toMatch(/(?:^|\/)dist\//);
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
