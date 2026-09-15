import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  ONE_TIME_SECRET_BYTES,
  issueOneTimeSecret,
  hashOneTimeSecret,
  verifyOneTimeSecret,
  ValidationError,
  isOk,
  isErr,
  type RandomBytes,
  type IssuedOneTimeSecret,
} from '../src/index';

describe('packages/core one-time secret (FND-CORE-26)', () => {
  const ZERO_SECRET = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const ZERO_SECRET_HASH = createHash('sha256').update(ZERO_SECRET, 'utf8').digest('hex');

  describe('constants and exports', () => {
    it('ONE_TIME_SECRET_BYTES is 32', () => {
      expect(ONE_TIME_SECRET_BYTES).toBe(32);
    });

    it('exports issueOneTimeSecret, hashOneTimeSecret, and verifyOneTimeSecret as functions', () => {
      expect(typeof issueOneTimeSecret).toBe('function');
      expect(typeof hashOneTimeSecret).toBe('function');
      expect(typeof verifyOneTimeSecret).toBe('function');
    });
  });

  describe('issueOneTimeSecret', () => {
    it('calls randomBytes exactly once with argument 32', () => {
      const randomSpy = vi.fn((size: number) => new Uint8Array(size));
      issueOneTimeSecret(randomSpy);

      expect(randomSpy).toHaveBeenCalledTimes(1);
      expect(randomSpy).toHaveBeenCalledWith(32);
    });

    it('passes ONE_TIME_SECRET_BYTES constant as size argument', () => {
      const randomSpy = vi.fn((size: number) => new Uint8Array(size));
      issueOneTimeSecret(randomSpy);

      expect(randomSpy).toHaveBeenCalledWith(ONE_TIME_SECRET_BYTES);
    });

    it('throws Error if randomBytes returns fewer than 32 bytes (e.g. 31 bytes)', () => {
      const mockRandom31: RandomBytes = () => new Uint8Array(31);
      expect(() => issueOneTimeSecret(mockRandom31)).toThrow(Error);
    });

    it('throws Error if randomBytes returns more than 32 bytes (e.g. 33 bytes)', () => {
      const mockRandom33: RandomBytes = () => new Uint8Array(33);
      expect(() => issueOneTimeSecret(mockRandom33)).toThrow(Error);
    });

    it('throws Error if randomBytes returns 0 bytes', () => {
      const mockRandom0: RandomBytes = () => new Uint8Array(0);
      expect(() => issueOneTimeSecret(mockRandom0)).toThrow(Error);
    });

    it('produces expected 43-character base64url secret and SHA-256 hex hash for 32 zero bytes', () => {
      const mockZeroRandom: RandomBytes = () => new Uint8Array(32);
      const issued: IssuedOneTimeSecret = issueOneTimeSecret(mockZeroRandom);

      expect(issued.secret).toBe(ZERO_SECRET);
      expect(issued.secret.length).toBe(43);
      expect(issued.secretHash).toBe(ZERO_SECRET_HASH);
      expect(issued.secretHash.length).toBe(64);
    });

    it('encodes secret in base64url without "=" padding and in valid charset', () => {
      const mockRandomAll255: RandomBytes = () => new Uint8Array(32).fill(255);
      const issued = issueOneTimeSecret(mockRandomAll255);

      const expectedSecret = Buffer.from(new Uint8Array(32).fill(255)).toString('base64url');
      const expectedHash = createHash('sha256').update(expectedSecret, 'utf8').digest('hex');

      expect(issued.secret).toBe(expectedSecret);
      expect(issued.secret.length).toBe(43);
      expect(issued.secret).not.toContain('=');
      expect(issued.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(issued.secretHash).toBe(expectedHash);
      expect(issued.secretHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('computes secretHash from UTF-8 string secret, not from raw bytes', () => {
      const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 13) % 256);
      const expectedSecret = Buffer.from(bytes).toString('base64url');
      const expectedHashFromSecretString = createHash('sha256').update(expectedSecret, 'utf8').digest('hex');
      const rawBytesHash = createHash('sha256').update(bytes).digest('hex');

      const issued = issueOneTimeSecret(() => bytes);

      expect(issued.secret).toBe(expectedSecret);
      expect(issued.secretHash).toBe(expectedHashFromSecretString);
      expect(issued.secretHash).not.toBe(rawBytesHash);
    });

    it('does not call Math.random internally', () => {
      const mathSpy = vi.spyOn(Math, 'random');
      try {
        issueOneTimeSecret(() => new Uint8Array(32));
        expect(mathSpy).not.toHaveBeenCalled();
      } finally {
        mathSpy.mockRestore();
      }
    });
  });

  describe('hashOneTimeSecret', () => {
    describe('success cases', () => {
      it('successfully hashes 43-character base64url zero secret to matching hex hash', () => {
        const res = hashOneTimeSecret(ZERO_SECRET);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(ZERO_SECRET_HASH);
          expect(res.value).toMatch(/^[0-9a-f]{64}$/);
        }
      });

      it('successfully hashes secret containing base64url characters "-" and "_"', () => {
        const secret = 'abc-123_XYZ-789_def-456_UVW-012_ghi-345_678';
        expect(secret.length).toBe(43);
        const expectedHash = createHash('sha256').update(secret, 'utf8').digest('hex');

        const res = hashOneTimeSecret(secret);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expectedHash);
        }
      });

      it('produces identical hash to issueOneTimeSecret for the same generated secret', () => {
        const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i + 42) % 256);
        const issued = issueOneTimeSecret(() => bytes);

        const res = hashOneTimeSecret(issued.secret);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(issued.secretHash);
        }
      });
    });

    describe('rejection rule 1: invalid_type (non-string inputs)', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        Infinity,
        true,
        false,
        {},
        { secret: ZERO_SECRET },
        [],
        [ZERO_SECRET],
        new Uint8Array(32),
        Buffer.from(ZERO_SECRET),
        Symbol('secret'),
        () => ZERO_SECRET,
        BigInt(42),
      ];

      it.each(nonStrings)('rejects non-string input %s with invalid_type', (input) => {
        const res = hashOneTimeSecret(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_type' });
        }
      });
    });

    describe('rejection rule 2: invalid_format (length not 43 or non-base64url characters)', () => {
      it('rejects empty string with invalid_format', () => {
        const res = hashOneTimeSecret('');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 42-character string with invalid_format', () => {
        const res = hashOneTimeSecret('A'.repeat(42));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 44-character string with invalid_format', () => {
        const res = hashOneTimeSecret('A'.repeat(44));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 1-character string with invalid_format', () => {
        const res = hashOneTimeSecret('A');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 64-character string with invalid_format', () => {
        const res = hashOneTimeSecret('A'.repeat(64));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects base64 "+" character with invalid_format', () => {
        const resEnding = hashOneTimeSecret('A'.repeat(42) + '+');
        expect(isErr(resEnding)).toBe(true);
        if (!resEnding.ok) {
          expect(resEnding.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        const resLeading = hashOneTimeSecret('+' + 'A'.repeat(42));
        expect(isErr(resLeading)).toBe(true);
        if (!resLeading.ok) {
          expect(resLeading.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects base64 "/" character with invalid_format', () => {
        const resEnding = hashOneTimeSecret('A'.repeat(42) + '/');
        expect(isErr(resEnding)).toBe(true);
        if (!resEnding.ok) {
          expect(resEnding.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        const resLeading = hashOneTimeSecret('/' + 'A'.repeat(42));
        expect(isErr(resLeading)).toBe(true);
        if (!resLeading.ok) {
          expect(resLeading.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects base64 padding "=" character with invalid_format', () => {
        const res43 = hashOneTimeSecret('A'.repeat(42) + '=');
        expect(isErr(res43)).toBe(true);
        if (!res43.ok) {
          expect(res43.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        const res44 = hashOneTimeSecret(ZERO_SECRET + '=');
        expect(isErr(res44)).toBe(true);
        if (!res44.ok) {
          expect(res44.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('does NOT trim surrounding spaces and rejects them with invalid_format', () => {
        // Leading space making length 44
        const resLeading44 = hashOneTimeSecret(' ' + ZERO_SECRET);
        expect(isErr(resLeading44)).toBe(true);
        if (!resLeading44.ok) {
          expect(resLeading44.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        // Trailing space making length 44
        const resTrailing44 = hashOneTimeSecret(ZERO_SECRET + ' ');
        expect(isErr(resTrailing44)).toBe(true);
        if (!resTrailing44.ok) {
          expect(resTrailing44.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        // Surrounding spaces making length 45
        const resBoth = hashOneTimeSecret(' ' + ZERO_SECRET + ' ');
        expect(isErr(resBoth)).toBe(true);
        if (!resBoth.ok) {
          expect(resBoth.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        // Leading space within 43 characters
        const resLeading43 = hashOneTimeSecret(' ' + 'A'.repeat(42));
        expect(isErr(resLeading43)).toBe(true);
        if (!resLeading43.ok) {
          expect(resLeading43.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        // Trailing space within 43 characters
        const resTrailing43 = hashOneTimeSecret('A'.repeat(42) + ' ');
        expect(isErr(resTrailing43)).toBe(true);
        if (!resTrailing43.ok) {
          expect(resTrailing43.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        // Tabs and newlines
        expect(isErr(hashOneTimeSecret('\t' + 'A'.repeat(42)))).toBe(true);
        expect(isErr(hashOneTimeSecret('A'.repeat(42) + '\n'))).toBe(true);
      });

      it('rejects punctuation, special symbols, and non-ASCII characters with invalid_format', () => {
        const invalidSymbols = ['.', '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', ':', ';', 'я'];
        for (const sym of invalidSymbols) {
          const secretWithSym = 'A'.repeat(20) + sym + 'A'.repeat(22);
          const res = hashOneTimeSecret(secretWithSym);
          expect(isErr(res), `Expected symbol "${sym}" to be rejected`).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        }
      });
    });
  });

  describe('verifyOneTimeSecret', () => {
    const baseNow = new Date('2026-09-16T12:00:00.000Z');
    const futureExpiry = new Date('2026-09-16T12:15:00.000Z');
    const pastExpiry = new Date('2026-09-16T11:45:00.000Z');
    const consumedTime = new Date('2026-09-16T11:50:00.000Z');

    it('succeeds when presented secret matches storedHash, consumedAt is null, and now < expiresAt', () => {
      const res = verifyOneTimeSecret({
        presented: ZERO_SECRET,
        storedHash: ZERO_SECRET_HASH,
        expiresAt: futureExpiry,
        consumedAt: null,
        now: baseNow,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeUndefined();
      }
    });

    it('succeeds for fresh secret issued by issueOneTimeSecret', () => {
      const issued = issueOneTimeSecret(() => new Uint8Array(32).fill(17));
      const res = verifyOneTimeSecret({
        presented: issued.secret,
        storedHash: issued.secretHash,
        expiresAt: new Date(baseNow.getTime() + 600000),
        consumedAt: null,
        now: baseNow,
      });

      expect(isOk(res)).toBe(true);
    });

    describe('strict order of checks', () => {
      it('check 1: rejects non-string presented with invalid_type even if consumed, expired, and wrong hash', () => {
        const res = verifyOneTimeSecret({
          presented: 12345,
          storedHash: 'wrong-hash',
          expiresAt: pastExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_type' });
        }
      });

      it('check 1: rejects malformed presented with invalid_format even if consumed, expired, and wrong hash', () => {
        const res = verifyOneTimeSecret({
          presented: 'too-short',
          storedHash: 'wrong-hash',
          expiresAt: pastExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('check 2 (main order check): wrong secret with non-null consumedAt and expired time returns invalid', () => {
        const wrongSecret = 'B'.repeat(43);
        const res = verifyOneTimeSecret({
          presented: wrongSecret,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: pastExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid' });
        }
      });

      it('check 2: wrong secret with consumedAt set and now < expiresAt returns invalid', () => {
        const wrongSecret = 'B'.repeat(43);
        const res = verifyOneTimeSecret({
          presented: wrongSecret,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: futureExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid' });
        }
      });

      it('check 2: wrong secret with consumedAt null and expired time returns invalid', () => {
        const wrongSecret = 'B'.repeat(43);
        const res = verifyOneTimeSecret({
          presented: wrongSecret,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: pastExpiry,
          consumedAt: null,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid' });
        }
      });

      it('check 2: returns invalid immediately if storedHash length is not 64 without throwing', () => {
        const wrongLengths = ['', '1234', 'a'.repeat(32), 'a'.repeat(63), 'a'.repeat(65), 'a'.repeat(128)];
        for (const badHash of wrongLengths) {
          expect(() => {
            const res = verifyOneTimeSecret({
              presented: ZERO_SECRET,
              storedHash: badHash,
              expiresAt: futureExpiry,
              consumedAt: null,
              now: baseNow,
            });
            expect(isErr(res)).toBe(true);
            if (!res.ok) {
              expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid' });
            }
          }).not.toThrow();
        }
      });

      it('check 2: returns invalid if storedHash is 64 chars but does not match computed hash', () => {
        const differentHash = '0'.repeat(64);
        const res = verifyOneTimeSecret({
          presented: ZERO_SECRET,
          storedHash: differentHash,
          expiresAt: futureExpiry,
          consumedAt: null,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid' });
        }
      });

      it('check 3: valid secret, consumed AND expired returns already_used (single-use before expiration)', () => {
        const res = verifyOneTimeSecret({
          presented: ZERO_SECRET,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: pastExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'already_used' });
        }
      });

      it('check 3: valid secret, consumed and NOT expired returns already_used', () => {
        const res = verifyOneTimeSecret({
          presented: ZERO_SECRET,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: futureExpiry,
          consumedAt: consumedTime,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'secret', reason: 'already_used' });
        }
      });

      it('check 4: valid secret, NOT consumed, but expired returns expired', () => {
        const res = verifyOneTimeSecret({
          presented: ZERO_SECRET,
          storedHash: ZERO_SECRET_HASH,
          expiresAt: pastExpiry,
          consumedAt: null,
          now: baseNow,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'expired' });
        }
      });

      describe('boundary test for expiration: now < expiresAt vs now >= expiresAt', () => {
        const exactExpiry = new Date('2026-09-16T12:00:00.000Z');

        it('now exactly at expiresAt returns expired', () => {
          const res = verifyOneTimeSecret({
            presented: ZERO_SECRET,
            storedHash: ZERO_SECRET_HASH,
            expiresAt: exactExpiry,
            consumedAt: null,
            now: new Date(exactExpiry.getTime()),
          });

          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'expired' });
          }
        });

        it('now 1ms after expiresAt returns expired', () => {
          const res = verifyOneTimeSecret({
            presented: ZERO_SECRET,
            storedHash: ZERO_SECRET_HASH,
            expiresAt: exactExpiry,
            consumedAt: null,
            now: new Date(exactExpiry.getTime() + 1),
          });

          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'expired' });
          }
        });

        it('now 1ms before expiresAt succeeds', () => {
          const res = verifyOneTimeSecret({
            presented: ZERO_SECRET,
            storedHash: ZERO_SECRET_HASH,
            expiresAt: exactExpiry,
            consumedAt: null,
            now: new Date(exactExpiry.getTime() - 1),
          });

          expect(isOk(res)).toBe(true);
        });
      });
    });
  });

  describe('source code hygiene', () => {
    const sourceFilePath = resolve(__dirname, '../src/one-time-secret.ts');
    const sourceContent = readFileSync(sourceFilePath, 'utf8');

    it('does not contain Math.random function calls in executable code', () => {
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bMath\.random\s*\(/);
    });

    it('contains required JSDoc warning that Math.random is unsuitable', () => {
      expect(sourceContent).toMatch(/Math\.random/);
    });
  });
});
