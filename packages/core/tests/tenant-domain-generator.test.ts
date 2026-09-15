import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  TENANT_DOMAIN_ADJECTIVES,
  TENANT_DOMAIN_NOUNS,
  generateTenantDomain,
  normalizeTenantDomain,
  RESERVED_TENANT_DOMAINS,
  isOk,
  type RandomInt,
} from '../src/index';

describe('packages/core tenant domain generator (FND-CORE-25)', () => {
  const EXPECTED_ADJECTIVES: readonly string[] = Object.freeze([
    'yasny',
    'tikhy',
    'bystry',
    'zolotoy',
    'serebryany',
    'vesenny',
    'lesnoy',
    'morskoy',
    'gorny',
    'solnechny',
    'lunny',
    'zvyozdny',
    'snezhny',
    'teply',
    'svetly',
    'smely',
    'mudry',
    'veseliy',
    'dobry',
    'shchedry',
    'chisty',
    'zvonkiy',
    'legkiy',
    'vernyy',
    'gordyy',
    'yarkiy',
    'nezhny',
    'rechnoy',
    'polevoy',
    'sadovy',
    'tayozhny',
    'stepnoy',
  ]);

  const EXPECTED_NOUNS: readonly string[] = Object.freeze([
    'sokol',
    'bor',
    'klen',
    'dub',
    'kedr',
    'les',
    'bereg',
    'kamen',
    'veter',
    'rassvet',
    'mayak',
    'parus',
    'kompas',
    'ruchey',
    'utes',
    'gorizont',
    'luch',
    'khrustal',
    'yantar',
    'granit',
    'orel',
    'volk',
    'los',
    'bobr',
    'grifon',
    'kit',
    'delfin',
    'sever',
    'yug',
    'zakat',
    'prostor',
    'tsvetok',
  ]);

  describe('TENANT_DOMAIN_ADJECTIVES dictionary', () => {
    it('is exported and is a frozen array', () => {
      expect(Array.isArray(TENANT_DOMAIN_ADJECTIVES)).toBe(true);
      expect(Object.isFrozen(TENANT_DOMAIN_ADJECTIVES)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (TENANT_DOMAIN_ADJECTIVES as string[]).push('novy');
      }).toThrow();
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (TENANT_DOMAIN_ADJECTIVES as string[])[0] = 'novy';
      }).toThrow();
    });

    it('contains exactly 32 words in the specified order', () => {
      expect(TENANT_DOMAIN_ADJECTIVES.length).toBe(32);
      expect(TENANT_DOMAIN_ADJECTIVES).toEqual(EXPECTED_ADJECTIVES);
    });

    it('contains no duplicate words', () => {
      const uniqueWords = new Set(TENANT_DOMAIN_ADJECTIVES);
      expect(uniqueWords.size).toBe(TENANT_DOMAIN_ADJECTIVES.length);
    });

    it('each adjective contains only lowercase latin characters (a-z)', () => {
      for (const word of TENANT_DOMAIN_ADJECTIVES) {
        expect(word).toMatch(/^[a-z]+$/);
      }
    });

    it('each adjective length is between 2 and 12 characters inclusive', () => {
      for (const word of TENANT_DOMAIN_ADJECTIVES) {
        expect(word.length).toBeGreaterThanOrEqual(2);
        expect(word.length).toBeLessThanOrEqual(12);
      }
    });
  });

  describe('TENANT_DOMAIN_NOUNS dictionary', () => {
    it('is exported and is a frozen array', () => {
      expect(Array.isArray(TENANT_DOMAIN_NOUNS)).toBe(true);
      expect(Object.isFrozen(TENANT_DOMAIN_NOUNS)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (TENANT_DOMAIN_NOUNS as string[]).push('dom');
      }).toThrow();
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (TENANT_DOMAIN_NOUNS as string[])[0] = 'dom';
      }).toThrow();
    });

    it('contains exactly 32 words in the specified order', () => {
      expect(TENANT_DOMAIN_NOUNS.length).toBe(32);
      expect(TENANT_DOMAIN_NOUNS).toEqual(EXPECTED_NOUNS);
    });

    it('contains no duplicate words', () => {
      const uniqueWords = new Set(TENANT_DOMAIN_NOUNS);
      expect(uniqueWords.size).toBe(TENANT_DOMAIN_NOUNS.length);
    });

    it('each noun contains only lowercase latin characters (a-z)', () => {
      for (const word of TENANT_DOMAIN_NOUNS) {
        expect(word).toMatch(/^[a-z]+$/);
      }
    });

    it('each noun length is between 2 and 12 characters inclusive', () => {
      for (const word of TENANT_DOMAIN_NOUNS) {
        expect(word.length).toBeGreaterThanOrEqual(2);
        expect(word.length).toBeLessThanOrEqual(12);
      }
    });
  });

  describe('Combinations and normalization guarantees', () => {
    it('variant space is exactly 32 * 32 * 10000 = 10,240,000', () => {
      const totalCombinations =
        TENANT_DOMAIN_ADJECTIVES.length * TENANT_DOMAIN_NOUNS.length * 10000;
      expect(totalCombinations).toBe(10_240_000);
    });

    it('each of the 32x32 word combinations with "0000" passes normalizeTenantDomain unchanged and is not reserved', () => {
      expect(TENANT_DOMAIN_ADJECTIVES.length).toBe(32);
      expect(TENANT_DOMAIN_NOUNS.length).toBe(32);

      let checkedCount = 0;
      for (const adj of TENANT_DOMAIN_ADJECTIVES) {
        for (const noun of TENANT_DOMAIN_NOUNS) {
          const domain = `${adj}-${noun}-0000`;
          checkedCount++;

          const normalized = normalizeTenantDomain(domain);
          expect(isOk(normalized)).toBe(true);
          if (isOk(normalized)) {
            expect(normalized.value).toBe(domain);
          }

          expect(RESERVED_TENANT_DOMAINS.includes(domain)).toBe(false);
        }
      }

      expect(checkedCount).toBe(1024);
    });

    it('combinations with edge-number "9999" also pass normalizeTenantDomain unchanged and are not reserved', () => {
      for (const adj of TENANT_DOMAIN_ADJECTIVES) {
        const domain = `${adj}-${TENANT_DOMAIN_NOUNS[0]}-9999`;
        const normalized = normalizeTenantDomain(domain);
        expect(isOk(normalized)).toBe(true);
        if (isOk(normalized)) {
          expect(normalized.value).toBe(domain);
        }
        expect(RESERVED_TENANT_DOMAINS.includes(domain)).toBe(false);
      }
    });
  });

  describe('generateTenantDomain function', () => {
    function createMockRandomInt(sequence: number[]): {
      fn: RandomInt;
      calls: Array<{ maxExclusive: number; returned: number }>;
    } {
      const calls: Array<{ maxExclusive: number; returned: number }> = [];
      let index = 0;
      const fn: RandomInt = (maxExclusive: number): number => {
        if (index >= sequence.length) {
          throw new Error(
            `RandomInt called more times than expected (${index + 1} calls, maxExclusive=${maxExclusive})`,
          );
        }
        const val = sequence[index++];
        calls.push({ maxExclusive, returned: val });
        return val;
      };
      return { fn, calls };
    }

    it('calls randomInt exactly 3 times in fixed order: (32), (32), (10000)', () => {
      const { fn, calls } = createMockRandomInt([0, 0, 0]);
      const result = generateTenantDomain(fn);

      expect(calls.length).toBe(3);
      expect(calls[0]).toEqual({ maxExclusive: 32, returned: 0 });
      expect(calls[1]).toEqual({ maxExclusive: 32, returned: 0 });
      expect(calls[2]).toEqual({ maxExclusive: 10000, returned: 0 });
      expect(result).toBe('yasny-sokol-0000');
    });

    it('returns "yasny-sokol-0000" for random sequence [0, 0, 0]', () => {
      const { fn } = createMockRandomInt([0, 0, 0]);
      expect(generateTenantDomain(fn)).toBe('yasny-sokol-0000');
    });

    it('returns "stepnoy-tsvetok-9999" for random sequence [31, 31, 9999]', () => {
      const { fn } = createMockRandomInt([31, 31, 9999]);
      expect(generateTenantDomain(fn)).toBe('stepnoy-tsvetok-9999');
    });

    it('returns "vesenny-klen-0042" for random sequence [5, 2, 42] (6th adjective, 3rd noun, 0042)', () => {
      const { fn } = createMockRandomInt([5, 2, 42]);
      expect(generateTenantDomain(fn)).toBe('vesenny-klen-0042');
    });

    it('returns "tikhy-bor-0357" for random sequence [1, 1, 357]', () => {
      const { fn } = createMockRandomInt([1, 1, 357]);
      expect(generateTenantDomain(fn)).toBe('tikhy-bor-0357');
    });

    it('returns "yasny-sokol-4821" for random sequence [0, 0, 4821]', () => {
      const { fn } = createMockRandomInt([0, 0, 4821]);
      expect(generateTenantDomain(fn)).toBe('yasny-sokol-4821');
    });

    describe('4-digit zero-padding format', () => {
      it('pads single digit numbers with three leading zeros (7 -> 0007)', () => {
        const { fn } = createMockRandomInt([0, 0, 7]);
        expect(generateTenantDomain(fn)).toBe('yasny-sokol-0007');
      });

      it('pads two digit numbers with two leading zeros (42 -> 0042)', () => {
        const { fn } = createMockRandomInt([0, 0, 42]);
        expect(generateTenantDomain(fn)).toBe('yasny-sokol-0042');
      });

      it('pads three digit numbers with one leading zero (357 -> 0357)', () => {
        const { fn } = createMockRandomInt([0, 0, 357]);
        expect(generateTenantDomain(fn)).toBe('yasny-sokol-0357');
      });

      it('keeps four digit numbers as four digits (9999 -> 9999)', () => {
        const { fn } = createMockRandomInt([0, 0, 9999]);
        expect(generateTenantDomain(fn)).toBe('yasny-sokol-9999');
      });
    });

    it('is deterministic: same random sequence produces identical result', () => {
      const { fn: fn1 } = createMockRandomInt([10, 15, 789]);
      const { fn: fn2 } = createMockRandomInt([10, 15, 789]);

      const res1 = generateTenantDomain(fn1);
      const res2 = generateTenantDomain(fn2);

      expect(res1).toBe(res2);
      expect(res1).toBe('lunny-gorizont-0789');
    });

    it('does not invoke Math.random internally', () => {
      const randomSpy = vi.spyOn(Math, 'random');
      try {
        const { fn } = createMockRandomInt([0, 0, 0]);
        generateTenantDomain(fn);
        expect(randomSpy).not.toHaveBeenCalled();
      } finally {
        randomSpy.mockRestore();
      }
    });

    it('every generated address passes normalizeTenantDomain and is not reserved', () => {
      const testCases: Array<[number, number, number]> = [
        [0, 0, 0],
        [31, 31, 9999],
        [5, 2, 42],
        [1, 1, 357],
        [0, 0, 4821],
        [10, 15, 789],
        [20, 25, 1],
        [30, 30, 5000],
      ];

      for (const [adjIdx, nounIdx, num] of testCases) {
        const { fn } = createMockRandomInt([adjIdx, nounIdx, num]);
        const domain = generateTenantDomain(fn);
        const normalized = normalizeTenantDomain(domain);
        expect(isOk(normalized)).toBe(true);
        if (isOk(normalized)) {
          expect(normalized.value).toBe(domain);
        }
        expect(RESERVED_TENANT_DOMAINS.includes(domain)).toBe(false);
      }
    });
  });

  describe('Source file static analysis', () => {
    const sourceFilePath = resolve(__dirname, '../src/tenant-domain-generator.ts');
    const sourceContent = readFileSync(sourceFilePath, 'utf8');

    it('does not contain Math.random function calls in executable code', () => {
      // Remove comments (single line and multi-line) before checking code
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bMath\.random\s*\(/);
    });

    it('contains required security JSDoc warnings regarding crypto.randomInt and Math.random', () => {
      expect(sourceContent).toMatch(/crypto\.randomInt/);
      expect(sourceContent).toMatch(/Math\.random/);
    });
  });
});
