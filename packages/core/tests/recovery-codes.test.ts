import { createHash, randomBytes as nodeCryptoRandomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  RECOVERY_CODE_COUNT,
  RECOVERY_CODE_BYTES,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashRecoveryCode,
  verifyRecoveryCode,
  ValidationError,
  isOk,
  isErr,
  type RandomBytes,
  type IssuedRecoveryCodes,
} from '../src/index';

describe('packages/core recovery codes (FND-CORE-30)', () => {
  const ZERO_NORMALIZED = 'AAAAAAAA';
  const ZERO_CODE = 'AAAA-AAAA';
  const ZERO_HASH = createHash('sha256').update(ZERO_NORMALIZED, 'utf8').digest('hex');

  describe('constants and exports', () => {
    it('RECOVERY_CODE_COUNT is 10', () => {
      expect(RECOVERY_CODE_COUNT).toBe(10);
      expect(typeof RECOVERY_CODE_COUNT).toBe('number');
    });

    it('RECOVERY_CODE_BYTES is 5', () => {
      expect(RECOVERY_CODE_BYTES).toBe(5);
      expect(typeof RECOVERY_CODE_BYTES).toBe('number');
    });

    it('exports all recovery code functions', () => {
      expect(typeof generateRecoveryCodes).toBe('function');
      expect(typeof normalizeRecoveryCode).toBe('function');
      expect(typeof hashRecoveryCode).toBe('function');
      expect(typeof verifyRecoveryCode).toBe('function');
    });
  });

  describe('generateRecoveryCodes', () => {
    it('calls randomBytes exactly once with argument 50 (10 * 5)', () => {
      const mockRandom = vi.fn((size: number) => new Uint8Array(size));
      generateRecoveryCodes(mockRandom);

      expect(mockRandom).toHaveBeenCalledTimes(1);
      expect(mockRandom).toHaveBeenCalledWith(50);
      expect(mockRandom).toHaveBeenCalledWith(RECOVERY_CODE_COUNT * RECOVERY_CODE_BYTES);
    });

    it('throws Error if randomBytes returns fewer than 50 bytes (e.g. 49 bytes)', () => {
      const mock49: RandomBytes = () => new Uint8Array(49);
      expect(() => generateRecoveryCodes(mock49)).toThrow(Error);
    });

    it('throws Error if randomBytes returns more than 50 bytes (e.g. 51 bytes)', () => {
      const mock51: RandomBytes = () => new Uint8Array(51);
      expect(() => generateRecoveryCodes(mock51)).toThrow(Error);
    });

    it('throws Error if randomBytes returns 0 bytes', () => {
      const mock0: RandomBytes = () => new Uint8Array(0);
      expect(() => generateRecoveryCodes(mock0)).toThrow(Error);
    });

    it('with 50 zero bytes returns 10 codes of AAAA-AAAA and corresponding SHA-256 hashes of AAAAAAAA', () => {
      const mockZeros: RandomBytes = (size: number) => new Uint8Array(size);
      const res: IssuedRecoveryCodes = generateRecoveryCodes(mockZeros);

      expect(res.codes).toHaveLength(10);
      expect(res.hashes).toHaveLength(10);

      for (let i = 0; i < 10; i++) {
        expect(res.codes[i]).toBe(ZERO_CODE);
        expect(res.hashes[i]).toBe(ZERO_HASH);
      }
    });

    it('returns frozen object and frozen arrays', () => {
      const mockZeros: RandomBytes = (size: number) => new Uint8Array(size);
      const res = generateRecoveryCodes(mockZeros);

      expect(Object.isFrozen(res)).toBe(true);
      expect(Object.isFrozen(res.codes)).toBe(true);
      expect(Object.isFrozen(res.hashes)).toBe(true);
    });

    it('order matches: hashes[i] is SHA-256 of normalized codes[i]', () => {
      const mockRandom: RandomBytes = (size: number) => new Uint8Array(nodeCryptoRandomBytes(size));
      const res = generateRecoveryCodes(mockRandom);

      for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
        const normalized = res.codes[i].replace(/-/g, '');
        const expectedHash = createHash('sha256').update(normalized, 'utf8').digest('hex');
        expect(res.hashes[i]).toBe(expectedHash);
      }
    });

    it('with random bytes produces 10 distinct codes and 10 distinct hashes', () => {
      const mockRandom: RandomBytes = (size: number) => new Uint8Array(nodeCryptoRandomBytes(size));
      const res = generateRecoveryCodes(mockRandom);

      expect(res.codes).toHaveLength(10);
      expect(res.hashes).toHaveLength(10);

      const uniqueCodes = new Set(res.codes);
      const uniqueHashes = new Set(res.hashes);
      expect(uniqueCodes.size).toBe(10);
      expect(uniqueHashes.size).toBe(10);

      for (const code of res.codes) {
        expect(code).toHaveLength(9);
        expect(code[4]).toBe('-');
        expect(code).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
      }

      for (const hash of res.hashes) {
        expect(hash).toHaveLength(64);
        expect(hash).toMatch(/^[0-9a-f]{64}$/);
      }
    });

    it('Base32 RFC 4648 bit-level encoding verification with 0xFF bytes produces 7777-7777', () => {
      const mockAllOnes: RandomBytes = (size: number) => {
        const arr = new Uint8Array(size);
        arr.fill(0xff);
        return arr;
      };
      const res = generateRecoveryCodes(mockAllOnes);

      for (let i = 0; i < 10; i++) {
        expect(res.codes[i]).toBe('7777-7777');
        const expectedHash = createHash('sha256').update('77777777', 'utf8').digest('hex');
        expect(res.hashes[i]).toBe(expectedHash);
      }
    });

    it('Base32 RFC 4648 test vector: known 5-byte sequence [0x68, 0x65, 0x6c, 0x6c, 0x6f] encodes to NDFG-Y3G7', () => {
      const knownBytes = [0x68, 0x65, 0x6c, 0x6c, 0x6f]; // "hello" in ASCII
      const mockVector: RandomBytes = (size: number) => {
        const arr = new Uint8Array(size);
        for (let i = 0; i < size; i++) {
          arr[i] = knownBytes[i % 5];
        }
        return arr;
      };
      const res = generateRecoveryCodes(mockVector);

      for (let i = 0; i < 10; i++) {
        expect(res.codes[i]).toBe('NDFG-Y3G7');
        const expectedHash = createHash('sha256').update('NDFGY3G7', 'utf8').digest('hex');
        expect(res.hashes[i]).toBe(expectedHash);
      }
    });
  });

  describe('normalizeRecoveryCode', () => {
    describe('rejects non-string inputs with invalid_type', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        12345,
        0,
        NaN,
        Infinity,
        true,
        false,
        Symbol('code'),
        {},
        [],
        ['ABCD-EFGH'],
        { code: 'ABCD-EFGH' },
        () => {},
      ];

      it.each(nonStrings)('rejects non-string: %s', (badInput) => {
        const res = normalizeRecoveryCode(badInput);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('whitespace, hyphen, and case normalization', () => {
      it("normalizes 'abcd-efgh' to 'ABCDEFGH'", () => {
        const res = normalizeRecoveryCode('abcd-efgh');
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('ABCDEFGH');
        }
      });

      it("normalizes ' ABCD EFGH ' to 'ABCDEFGH'", () => {
        const res = normalizeRecoveryCode(' ABCD EFGH ');
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('ABCDEFGH');
        }
      });

      it("normalizes 'ab-cd-ef-gh' to 'ABCDEFGH'", () => {
        const res = normalizeRecoveryCode('ab-cd-ef-gh');
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('ABCDEFGH');
        }
      });

      it('normalizes arbitrary spaces, multiple hyphens, mixed casing', () => {
        const variants = [
          '  a b - c d - e f - g h  ',
          'ABCD--EFGH',
          '---abcd---efgh---',
          '\tabcd\nefgh\r',
          'aBcDeFgH',
          '  a-B-c-D-e-F-g-H  ',
        ];

        for (const v of variants) {
          const res = normalizeRecoveryCode(v);
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value).toBe('ABCDEFGH');
          }
        }
      });

      it('normalizes codes containing Base32 digits 2-7', () => {
        const res = normalizeRecoveryCode('2345-67ab');
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('234567AB');
        }
      });
    });

    describe('rejects invalid length or characters outside Base32 alphabet with invalid_format', () => {
      it("rejects 'ABCD-EFG' (7 characters) with invalid_format", () => {
        const res = normalizeRecoveryCode('ABCD-EFG');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_format',
          });
        }
      });

      it("rejects 'ABCD-EFGH1' (9 characters) with invalid_format", () => {
        const res = normalizeRecoveryCode('ABCD-EFGH1');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_format',
          });
        }
      });

      it("rejects 'ABCD-EFG0' (contains 0, not in Base32) with invalid_format", () => {
        const res = normalizeRecoveryCode('ABCD-EFG0');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_format',
          });
        }
      });

      it('rejects digits 0, 1, 8, 9 (not in RFC 4648 Base32 alphabet) without substituting', () => {
        const badDigits = ['0', '1', '8', '9'];
        for (const d of badDigits) {
          const res = normalizeRecoveryCode(`ABCD-EFG${d}`);
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({
              field: 'code',
              reason: 'invalid_format',
            });
          }
        }
      });

      it('rejects empty string and string with only whitespace/hyphens', () => {
        const emptyVariants = ['', ' ', '   ', '-', '---', ' - - - '];
        for (const ev of emptyVariants) {
          const res = normalizeRecoveryCode(ev);
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({
              field: 'code',
              reason: 'invalid_format',
            });
          }
        }
      });

      it('rejects special characters, punctuation, and non-ASCII', () => {
        const invalidChars = [
          'ABCD-EFG!',
          'ABCD-EFG@',
          'ABCD-EFG#',
          'ABCD-EFG$',
          'ABCD-EFG%',
          'ABCD_EFGH',
          'ABCD.EFGH',
          'АВСD-EFGH',
        ];
        for (const ic of invalidChars) {
          const res = normalizeRecoveryCode(ic);
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({
              field: 'code',
              reason: 'invalid_format',
            });
          }
        }
      });
    });
  });

  describe('hashRecoveryCode', () => {
    it('rejects non-string with invalid_type', () => {
      const res = hashRecoveryCode(null);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'code',
          reason: 'invalid_type',
        });
      }
    });

    it('rejects invalid format with invalid_format', () => {
      const res = hashRecoveryCode('ABCD-EFG0');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'code',
          reason: 'invalid_format',
        });
      }
    });

    it('normalizes code before hashing and produces lowercase SHA-256 hex', () => {
      const res1 = hashRecoveryCode('abcd-efgh');
      const res2 = hashRecoveryCode(' ABCD EFGH ');
      const res3 = hashRecoveryCode('ab-cd-ef-gh');

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      expect(isOk(res3)).toBe(true);

      const expected = createHash('sha256').update('ABCDEFGH', 'utf8').digest('hex');

      if (res1.ok && res2.ok && res3.ok) {
        expect(res1.value).toBe(expected);
        expect(res2.value).toBe(expected);
        expect(res3.value).toBe(expected);
        expect(res1.value).toMatch(/^[0-9a-f]{64}$/);
      }
    });

    it('hashes ZERO_CODE AAAA-AAAA to ZERO_HASH', () => {
      const res = hashRecoveryCode(ZERO_CODE);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(ZERO_HASH);
      }
    });
  });

  describe('verifyRecoveryCode', () => {
    const CODE_A = 'ABCD-EFGH';
    const CODE_B = 'IJKL-MNOP';

    const HASH_A = createHash('sha256').update('ABCDEFGH', 'utf8').digest('hex');
    const HASH_B = createHash('sha256').update('IJKLMNOP', 'utf8').digest('hex');
    const HASH_C = createHash('sha256').update('QRSTUVWX', 'utf8').digest('hex');

    describe('check 1: presented normalization failure returned as is', () => {
      it('returns invalid_type when presented is null', () => {
        const res = verifyRecoveryCode({
          presented: null,
          storedHashes: [HASH_A],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_type',
          });
        }
      });

      it('returns invalid_type when presented is a number', () => {
        const res = verifyRecoveryCode({
          presented: 12345,
          storedHashes: [HASH_A],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_type',
          });
        }
      });

      it('returns invalid_format when presented has invalid length', () => {
        const res = verifyRecoveryCode({
          presented: 'ABCD-EFG',
          storedHashes: [HASH_A],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_format',
          });
        }
      });

      it('returns invalid_format when presented has invalid characters', () => {
        const res = verifyRecoveryCode({
          presented: 'ABCD-EFG0',
          storedHashes: [HASH_A],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid_format',
          });
        }
      });
    });

    describe('check 2 & 3: match against storedHashes; no match returns invalid', () => {
      it('returns invalid when storedHashes is empty', () => {
        const res = verifyRecoveryCode({
          presented: CODE_A,
          storedHashes: [],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid',
          });
        }
      });

      it('returns invalid when code does not match any stored hash', () => {
        const res = verifyRecoveryCode({
          presented: CODE_A,
          storedHashes: [HASH_B, HASH_C],
          usedHashes: [],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid',
          });
        }
      });

      it('CRITICAL: incorrect code with non-empty usedHashes returns invalid, NOT already_used', () => {
        const res = verifyRecoveryCode({
          presented: CODE_A,
          storedHashes: [HASH_B, HASH_C],
          usedHashes: [HASH_B, HASH_C],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'invalid',
          });
        }
      });
    });

    describe('check 4: code matched in storedHashes, but exists in usedHashes returns already_used', () => {
      it('CRITICAL: code matched with usedHashes returns already_used', () => {
        const res = verifyRecoveryCode({
          presented: CODE_B,
          storedHashes: [HASH_A, HASH_B, HASH_C],
          usedHashes: [HASH_B],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'already_used',
          });
        }
      });

      it('returns already_used when presented code is formatted differently but matches used hash', () => {
        const res = verifyRecoveryCode({
          presented: '  ijkl-mnop  ',
          storedHashes: [HASH_A, HASH_B, HASH_C],
          usedHashes: [HASH_B],
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'code',
            reason: 'already_used',
          });
        }
      });
    });

    describe('check 5: success returns index and hash', () => {
      it('returns index and hash for matching code at index 0', () => {
        const res = verifyRecoveryCode({
          presented: CODE_A,
          storedHashes: [HASH_A, HASH_B, HASH_C],
          usedHashes: [],
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({
            index: 0,
            hash: HASH_A,
          });
        }
      });

      it('returns index and hash for matching code at index 1', () => {
        const res = verifyRecoveryCode({
          presented: CODE_B,
          storedHashes: [HASH_A, HASH_B, HASH_C],
          usedHashes: [],
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({
            index: 1,
            hash: HASH_B,
          });
        }
      });

      it('returns index and hash for matching code at index 2 with usedHashes containing other hashes', () => {
        const res = verifyRecoveryCode({
          presented: 'qr-st-uv-wx',
          storedHashes: [HASH_A, HASH_B, HASH_C],
          usedHashes: [HASH_A, HASH_B],
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({
            index: 2,
            hash: HASH_C,
          });
        }
      });

      it('returns frozen result object on success', () => {
        const res = verifyRecoveryCode({
          presented: CODE_A,
          storedHashes: [HASH_A],
          usedHashes: [],
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });

      it('does not mutate input arrays', () => {
        const stored = Object.freeze([HASH_A, HASH_B, HASH_C]);
        const used = Object.freeze([HASH_A]);

        const res = verifyRecoveryCode({
          presented: CODE_B,
          storedHashes: stored,
          usedHashes: used,
        });

        expect(isOk(res)).toBe(true);
        expect(stored).toHaveLength(3);
        expect(used).toHaveLength(1);
      });
    });

    describe('end-to-end cycle: issuance through verification and consumption', () => {
      it('issued code verifies with its hash, neighbour code verifies with its own index', () => {
        const mockRandom: RandomBytes = (size: number) => new Uint8Array(nodeCryptoRandomBytes(size));
        const issued = generateRecoveryCodes(mockRandom);

        // Verify code at index 3
        const res3 = verifyRecoveryCode({
          presented: issued.codes[3],
          storedHashes: issued.hashes,
          usedHashes: [],
        });
        expect(isOk(res3)).toBe(true);
        if (res3.ok) {
          expect(res3.value.index).toBe(3);
          expect(res3.value.hash).toBe(issued.hashes[3]);
        }

        // Verify neighbour code at index 4
        const res4 = verifyRecoveryCode({
          presented: issued.codes[4],
          storedHashes: issued.hashes,
          usedHashes: [],
        });
        expect(isOk(res4)).toBe(true);
        if (res4.ok) {
          expect(res4.value.index).toBe(4);
          expect(res4.value.hash).toBe(issued.hashes[4]);
        }

        // Simulate consuming code 3
        const used = [issued.hashes[3]];

        // Now code 3 is already_used
        const res3Used = verifyRecoveryCode({
          presented: issued.codes[3],
          storedHashes: issued.hashes,
          usedHashes: used,
        });
        expect(isErr(res3Used)).toBe(true);
        if (!res3Used.ok) {
          expect(res3Used.error.details).toEqual({
            field: 'code',
            reason: 'already_used',
          });
        }

        // Neighbour code 4 is still valid
        const res4StillValid = verifyRecoveryCode({
          presented: issued.codes[4],
          storedHashes: issued.hashes,
          usedHashes: used,
        });
        expect(isOk(res4StillValid)).toBe(true);
        if (res4StillValid.ok) {
          expect(res4StillValid.value.index).toBe(4);
        }
      });
    });
  });

  describe('source code hygiene and documentation', () => {
    const sourceFilePath = resolve(__dirname, '../src/recovery-codes.ts');
    const sourceContent = readFileSync(sourceFilePath, 'utf8');

    it('does not contain Math.random function calls in executable code', () => {
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bMath\.random\s*\(/);
    });

    it('contains required JSDoc warning that Math.random is unsuitable or mentions crypto.randomBytes', () => {
      expect(sourceContent).toMatch(/crypto\.randomBytes/);
      expect(sourceContent).toMatch(/Math\.random/);
    });

    it('uses timingSafeEqual for constant-time hash comparison', () => {
      expect(sourceContent).toMatch(/\btimingSafeEqual\b/);
    });

    it('contains required JSDoc note on verifyRecoveryCode that caller marks hash used in transaction', () => {
      expect(sourceContent).toMatch(/транзакци/i);
    });
  });
});
