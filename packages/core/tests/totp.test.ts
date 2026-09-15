import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  TOTP_SECRET_BYTES,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  generateTotpSecret,
  decodeTotpSecret,
  computeHotp,
  totpStep,
  verifyTotp,
  buildTotpUri,
  ValidationError,
  isOk,
  isErr,
  type RandomBytes,
} from '../src/index';

describe('packages/core TOTP (FND-CORE-28)', () => {
  // RFC 4226 / 6238 standard test vector key: ASCII '12345678901234567890' (20 bytes)
  const RFC_KEY_ASCII = '12345678901234567890';
  const RFC_KEY_BYTES = Uint8Array.from(Buffer.from(RFC_KEY_ASCII, 'ascii'));
  const RFC_KEY_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  const ZERO_BYTES_20 = new Uint8Array(20);
  const ZERO_SECRET_BASE32 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

  describe('constants and exports', () => {
    it('TOTP_SECRET_BYTES is 20', () => {
      expect(TOTP_SECRET_BYTES).toBe(20);
    });

    it('TOTP_DIGITS is 6', () => {
      expect(TOTP_DIGITS).toBe(6);
    });

    it('TOTP_PERIOD_SECONDS is 30', () => {
      expect(TOTP_PERIOD_SECONDS).toBe(30);
    });

    it('exports all required functions', () => {
      expect(typeof generateTotpSecret).toBe('function');
      expect(typeof decodeTotpSecret).toBe('function');
      expect(typeof computeHotp).toBe('function');
      expect(typeof totpStep).toBe('function');
      expect(typeof verifyTotp).toBe('function');
      expect(typeof buildTotpUri).toBe('function');
    });
  });

  describe('generateTotpSecret', () => {
    it('calls randomBytes exactly once with argument 20', () => {
      const randomSpy = vi.fn((size: number) => new Uint8Array(size));
      generateTotpSecret(randomSpy);

      expect(randomSpy).toHaveBeenCalledTimes(1);
      expect(randomSpy).toHaveBeenCalledWith(20);
      expect(randomSpy).toHaveBeenCalledWith(TOTP_SECRET_BYTES);
    });

    it('throws Error if randomBytes returns fewer than 20 bytes (e.g. 19 bytes)', () => {
      const mockRandom19: RandomBytes = () => new Uint8Array(19);
      expect(() => generateTotpSecret(mockRandom19)).toThrow(Error);
    });

    it('throws Error if randomBytes returns more than 20 bytes (e.g. 21 bytes)', () => {
      const mockRandom21: RandomBytes = () => new Uint8Array(21);
      expect(() => generateTotpSecret(mockRandom21)).toThrow(Error);
    });

    it('throws Error if randomBytes returns 0 bytes', () => {
      const mockRandom0: RandomBytes = () => new Uint8Array(0);
      expect(() => generateTotpSecret(mockRandom0)).toThrow(Error);
    });

    it('throws Error if randomBytes returns 32 bytes', () => {
      const mockRandom32: RandomBytes = () => new Uint8Array(32);
      expect(() => generateTotpSecret(mockRandom32)).toThrow(Error);
    });

    it('encodes 20 zero bytes into 32 "A" characters without "=" padding', () => {
      const secret = generateTotpSecret(() => new Uint8Array(20));
      expect(secret).toBe(ZERO_SECRET_BASE32);
      expect(secret.length).toBe(32);
      expect(secret).not.toContain('=');
    });

    it('encodes RFC key bytes into expected Base32 string', () => {
      const secret = generateTotpSecret(() => RFC_KEY_BYTES);
      expect(secret).toBe(RFC_KEY_BASE32);
      expect(secret.length).toBe(32);
      expect(secret).not.toContain('=');
    });

    it('encodes 20 bytes of 0xFF into 32 "7" characters', () => {
      const secret = generateTotpSecret(() => new Uint8Array(20).fill(0xff));
      expect(secret).toBe('77777777777777777777777777777777');
      expect(secret.length).toBe(32);
      expect(secret).not.toContain('=');
    });

    it('always generates uppercase Base32 alphabet [A-Z2-7] of length 32', () => {
      const mockRandom: RandomBytes = () => {
        const bytes = new Uint8Array(20);
        for (let i = 0; i < 20; i++) {
          bytes[i] = (i * 37 + 11) % 256;
        }
        return bytes;
      };
      const secret = generateTotpSecret(mockRandom);
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(secret.length).toBe(32);
    });

    it('does not call Math.random internally', () => {
      const mathSpy = vi.spyOn(Math, 'random');
      try {
        generateTotpSecret(() => new Uint8Array(20));
        expect(mathSpy).not.toHaveBeenCalled();
      } finally {
        mathSpy.mockRestore();
      }
    });
  });

  describe('decodeTotpSecret', () => {
    describe('success cases', () => {
      it('decodes 32 "A"s to 20 zero bytes', () => {
        const res = decodeTotpSecret(ZERO_SECRET_BASE32);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBeInstanceOf(Uint8Array);
          expect(res.value.length).toBe(20);
          expect(res.value).toEqual(ZERO_BYTES_20);
        }
      });

      it('decodes RFC Base32 key to expected 20 ASCII bytes', () => {
        const res = decodeTotpSecret(RFC_KEY_BASE32);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBeInstanceOf(Uint8Array);
          expect(res.value.length).toBe(20);
          expect(res.value).toEqual(RFC_KEY_BYTES);
          expect(Buffer.from(res.value).toString('ascii')).toBe(RFC_KEY_ASCII);
        }
      });

      it('decodes 32 "7"s to 20 bytes of 0xFF', () => {
        const res = decodeTotpSecret('77777777777777777777777777777777');
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBeInstanceOf(Uint8Array);
          expect(res.value.length).toBe(20);
          expect(res.value).toEqual(new Uint8Array(20).fill(0xff));
        }
      });

      it('round-trips with generateTotpSecret for arbitrary 20-byte arrays', () => {
        const original = Uint8Array.from({ length: 20 }, (_, i) => (i * 13 + 7) % 256);
        const secret = generateTotpSecret(() => original);
        const decoded = decodeTotpSecret(secret);

        expect(isOk(decoded)).toBe(true);
        if (decoded.ok) {
          expect(decoded.value).toEqual(original);
        }
      });
    });

    describe('rejection: invalid_type (non-string inputs)', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        12345,
        0,
        -1,
        NaN,
        Infinity,
        true,
        false,
        {},
        { secret: RFC_KEY_BASE32 },
        [],
        [RFC_KEY_BASE32],
        new Uint8Array(20),
        Buffer.from(RFC_KEY_BASE32),
        Symbol('secret'),
        () => RFC_KEY_BASE32,
        BigInt(100),
      ];

      it.each(nonStrings)('rejects non-string input %s with invalid_type', (input) => {
        const res = decodeTotpSecret(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_type' });
        }
      });
    });

    describe('rejection: invalid_format (length not 32 or invalid Base32 charset)', () => {
      it('rejects empty string with invalid_format', () => {
        const res = decodeTotpSecret('');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 31-character string with invalid_format', () => {
        const res = decodeTotpSecret('A'.repeat(31));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects 33-character string with invalid_format', () => {
        const res = decodeTotpSecret('A'.repeat(33));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects lowercase characters without fixing them', () => {
        const lowercaseAll = RFC_KEY_BASE32.toLowerCase();
        const resAll = decodeTotpSecret(lowercaseAll);
        expect(isErr(resAll)).toBe(true);
        if (!resAll.ok) {
          expect(resAll.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        const singleLower = 'A'.repeat(31) + 'b';
        const resSingle = decodeTotpSecret(singleLower);
        expect(isErr(resSingle)).toBe(true);
        if (!resSingle.ok) {
          expect(resSingle.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('rejects padding "=" without fixing', () => {
        const resWithPad = 'A'.repeat(31) + '=';
        const res = decodeTotpSecret(resWithPad);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }

        const res32PlusPad = 'A'.repeat(32) + '====';
        const resPad4 = decodeTotpSecret(res32PlusPad);
        expect(isErr(resPad4)).toBe(true);
        if (!resPad4.ok) {
          expect(resPad4.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
        }
      });

      it('does NOT trim surrounding or internal whitespace and rejects it', () => {
        expect(isErr(decodeTotpSecret(' ' + 'A'.repeat(31)))).toBe(true);
        expect(isErr(decodeTotpSecret('A'.repeat(31) + ' '))).toBe(true);
        expect(isErr(decodeTotpSecret(' ' + RFC_KEY_BASE32 + ' '))).toBe(true);
        expect(isErr(decodeTotpSecret('A'.repeat(16) + ' ' + 'A'.repeat(15)))).toBe(true);
        expect(isErr(decodeTotpSecret('\t' + 'A'.repeat(31)))).toBe(true);
        expect(isErr(decodeTotpSecret('A'.repeat(31) + '\n'))).toBe(true);
      });

      it('rejects non-Base32 digits 0, 1, 8, 9 with invalid_format', () => {
        for (const digit of ['0', '1', '8', '9']) {
          const secretWithDigit = 'A'.repeat(15) + digit + 'A'.repeat(16);
          const res = decodeTotpSecret(secretWithDigit);
          expect(isErr(res), `Expected digit ${digit} to be rejected`).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        }
      });

      it('rejects special symbols, punctuation, and non-ASCII chars', () => {
        const symbols = ['-', '_', '+', '/', '=', '.', '!', '@', '#', '$', '%', 'я'];
        for (const sym of symbols) {
          const secret = 'A'.repeat(10) + sym + 'A'.repeat(21);
          const res = decodeTotpSecret(secret);
          expect(isErr(res), `Expected symbol ${sym} to be rejected`).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        }
      });
    });
  });

  describe('computeHotp', () => {
    // RFC 4226 Appendix D official test vectors
    // Key = 0x3132333435363738393031323334353637383930 ('12345678901234567890')
    const rfc4226Vectors: Array<{ counter: number; expected: string }> = [
      { counter: 0, expected: '755224' },
      { counter: 1, expected: '287082' },
      { counter: 2, expected: '359152' },
      { counter: 3, expected: '969429' },
      { counter: 4, expected: '338314' },
      { counter: 5, expected: '254676' },
      { counter: 6, expected: '287922' },
      { counter: 7, expected: '162583' },
      { counter: 8, expected: '399871' },
      { counter: 9, expected: '520489' },
    ];

    it.each(rfc4226Vectors)(
      'computes correct HOTP code for counter $counter: $expected',
      ({ counter, expected }) => {
        const result = computeHotp(RFC_KEY_BYTES, counter);
        expect(result).toBe(expected);
      },
    );

    it('preserves leading zeros up to exactly 6 digits', () => {
      // From RFC 6238 Appendix B: counter 41152263 produces '005924'
      const code41152263 = computeHotp(RFC_KEY_BYTES, 41152263);
      expect(code41152263).toBe('005924');
      expect(code41152263.length).toBe(6);

      // counter 37037036 produces '081804'
      const code37037036 = computeHotp(RFC_KEY_BYTES, 37037036);
      expect(code37037036).toBe('081804');
      expect(code37037036.length).toBe(6);

      // counter 37037037 produces '050471'
      const code37037037 = computeHotp(RFC_KEY_BYTES, 37037037);
      expect(code37037037).toBe('050471');
      expect(code37037037.length).toBe(6);
    });

    it('encodes counter as 8-byte big-endian', () => {
      // Verify independence from platform endianness on large 32-bit/64-bit counters
      const largeCounter = 2000000000;
      const code = computeHotp(RFC_KEY_BYTES, Math.floor(largeCounter / 30));
      expect(code).toBe('279037');
    });
  });

  describe('totpStep', () => {
    it('computes Math.floor(now.getTime() / 1000 / TOTP_PERIOD_SECONDS)', () => {
      expect(totpStep(new Date(0))).toBe(0);
      expect(totpStep(new Date(29999))).toBe(0);
      expect(totpStep(new Date(30000))).toBe(1);
      expect(totpStep(new Date(59999))).toBe(1);
      expect(totpStep(new Date(60000))).toBe(2);
      expect(totpStep(new Date(90000))).toBe(3);
    });

    // RFC 6238 Appendix B test vectors (T in seconds, period 30s)
    const rfc6238StepVectors: Array<{ timeSec: number; expectedStep: number; expectedCode: string }> = [
      { timeSec: 59, expectedStep: 1, expectedCode: '287082' },
      { timeSec: 1111111109, expectedStep: 37037036, expectedCode: '081804' },
      { timeSec: 1111111111, expectedStep: 37037037, expectedCode: '050471' },
      { timeSec: 1234567890, expectedStep: 41152263, expectedCode: '005924' },
      { timeSec: 2000000000, expectedStep: 66666666, expectedCode: '279037' },
      { timeSec: 20000000000, expectedStep: 666666666, expectedCode: '353130' },
    ];

    it.each(rfc6238StepVectors)(
      'computes step $expectedStep and code $expectedCode at time $timeSec s',
      ({ timeSec, expectedStep, expectedCode }) => {
        const date = new Date(timeSec * 1000);
        const step = totpStep(date);
        expect(step).toBe(expectedStep);

        const code = computeHotp(RFC_KEY_BYTES, step);
        expect(code).toBe(expectedCode);
      },
    );
  });

  describe('verifyTotp', () => {
    // Standard test time: 1234567890 s
    // step = 41152263
    // step - 1 (41152262) -> codePrev
    // step     (41152263) -> '005924'
    // step + 1 (41152264) -> codeNext
    // step - 2 (41152261) -> codeMinus2
    // step + 2 (41152265) -> codePlus2
    const baseDate = new Date(1234567890 * 1000);
    const currentStep = 41152263;
    const stepMinus1 = currentStep - 1;
    const stepPlus1 = currentStep + 1;
    const stepMinus2 = currentStep - 2;
    const stepPlus2 = currentStep + 2;

    let codeCurrent: string;
    let codeMinus1: string;
    let codePlus1: string;
    let codeMinus2: string;
    let codePlus2: string;

    beforeAll(() => {
      try {
        codeCurrent = computeHotp(RFC_KEY_BYTES, currentStep);
        codeMinus1 = computeHotp(RFC_KEY_BYTES, stepMinus1);
        codePlus1 = computeHotp(RFC_KEY_BYTES, stepPlus1);
        codeMinus2 = computeHotp(RFC_KEY_BYTES, stepMinus2);
        codePlus2 = computeHotp(RFC_KEY_BYTES, stepPlus2);
      } catch {
        // May fail if not implemented yet
      }
    });

    describe('success cases', () => {
      it('accepts valid code for current step when lastUsedStep is null', () => {
        const res = verifyTotp({
          code: codeCurrent,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: null,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: currentStep });
        }
      });

      it('accepts valid code for current step when lastUsedStep is currentStep - 1', () => {
        const res = verifyTotp({
          code: codeCurrent,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: currentStep - 1,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: currentStep });
        }
      });

      it('accepts valid code for step - 1 when lastUsedStep is null', () => {
        const res = verifyTotp({
          code: codeMinus1,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: null,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: stepMinus1 });
        }
      });

      it('accepts valid code for step - 1 when lastUsedStep is currentStep - 2', () => {
        const res = verifyTotp({
          code: codeMinus1,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: stepMinus2,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: stepMinus1 });
        }
      });

      it('accepts valid code for step + 1 when lastUsedStep is null', () => {
        const res = verifyTotp({
          code: codePlus1,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: null,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: stepPlus1 });
        }
      });

      it('accepts valid code for step + 1 when lastUsedStep is currentStep', () => {
        const res = verifyTotp({
          code: codePlus1,
          secret: RFC_KEY_BASE32,
          now: baseDate,
          lastUsedStep: currentStep,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({ step: stepPlus1 });
        }
      });
    });

    describe('strict order of checks and failure cases', () => {
      describe('check 1: code validation ({ field: "code", reason })', () => {
        const nonStringCodes: unknown[] = [
          null,
          undefined,
          5924,
          59240,
          123456,
          NaN,
          Infinity,
          true,
          false,
          {},
          [],
          ['005924'],
          Symbol('005924'),
        ];

        it.each(nonStringCodes)('rejects non-string code %s with invalid_type', (badCode) => {
          const res = verifyTotp({
            code: badCode,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });

          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_type' });
          }
        });

        it('rejects 5-digit code "12345" with invalid_format', () => {
          const res = verifyTotp({
            code: '12345',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('rejects 7-digit code "1234567" with invalid_format', () => {
          const res = verifyTotp({
            code: '1234567',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('does NOT trim leading space and rejects " 123456" with invalid_format', () => {
          const res = verifyTotp({
            code: ' 123456',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('does NOT trim trailing space and rejects "123456 " with invalid_format', () => {
          const res = verifyTotp({
            code: '123456 ',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('rejects code containing letters like "12345a" with invalid_format', () => {
          const res = verifyTotp({
            code: '12345a',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('rejects non-ASCII digits (e.g. Arabic digits "١٢٣٤٥٦") with invalid_format', () => {
          const res = verifyTotp({
            code: '١٢٣٤٥٦',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('rejects empty string "" with invalid_format', () => {
          const res = verifyTotp({
            code: '',
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });

        it('check 1 occurs BEFORE check 2: invalid code format with invalid secret returns code error', () => {
          const res = verifyTotp({
            code: 'bad',
            secret: 'invalid-secret',
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid_format' });
          }
        });
      });

      describe('check 2: secret decoding ({ field: "secret", reason })', () => {
        it('returns decodeTotpSecret error as-is when secret is invalid format', () => {
          const res = verifyTotp({
            code: '123456',
            secret: 'A'.repeat(31),
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        });

        it('returns invalid_format when secret contains lowercase letters', () => {
          const res = verifyTotp({
            code: '123456',
            secret: RFC_KEY_BASE32.toLowerCase(),
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        });

        it('returns invalid_format when secret has padding =', () => {
          const res = verifyTotp({
            code: '123456',
            secret: 'A'.repeat(31) + '=',
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_format' });
          }
        });

        it('returns invalid_type when secret is not a string', () => {
          const res = verifyTotp({
            code: '123456',
            secret: null as unknown as string,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'secret', reason: 'invalid_type' });
          }
        });
      });

      describe('check 3 & 4: code match against steps -1, 0, +1 (tolerance window)', () => {
        it('rejects step - 2 code with invalid', () => {
          const res = verifyTotp({
            code: codeMinus2,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid' });
          }
        });

        it('rejects step + 2 code with invalid', () => {
          const res = verifyTotp({
            code: codePlus2,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid' });
          }
        });

        it('rejects completely wrong 6-digit code with invalid', () => {
          const wrongCode = codeCurrent === '999999' ? '888888' : '999999';
          const res = verifyTotp({
            code: wrongCode,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid' });
          }
        });

        it('CRITICAL: wrong code when lastUsedStep is equal to currentStep returns invalid, NOT replayed', () => {
          // Check 4 (neither matched) happens BEFORE check 5 (matched step <= lastUsedStep)
          const wrongCode = codeCurrent === '999999' ? '888888' : '999999';
          const res = verifyTotp({
            code: wrongCode,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: currentStep,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid' });
          }
        });

        it('wrong code with lastUsedStep in the future returns invalid, NOT replayed', () => {
          const wrongCode = codeCurrent === '999999' ? '888888' : '999999';
          const res = verifyTotp({
            code: wrongCode,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: currentStep + 10,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'invalid' });
          }
        });
      });

      describe('check 5: anti-replay protection ({ field: "code", reason: "replayed" })', () => {
        it('CRITICAL: returns replayed when current step code is presented and lastUsedStep === currentStep', () => {
          const res = verifyTotp({
            code: codeCurrent,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: currentStep,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'replayed' });
          }
        });

        it('returns replayed when current step code is presented and lastUsedStep > currentStep', () => {
          const res = verifyTotp({
            code: codeCurrent,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: currentStep + 1,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'replayed' });
          }
        });

        it('returns replayed when step - 1 code is presented and lastUsedStep === stepMinus1', () => {
          const res = verifyTotp({
            code: codeMinus1,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: stepMinus1,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'replayed' });
          }
        });

        it('returns replayed when step - 1 code is presented and lastUsedStep === currentStep', () => {
          const res = verifyTotp({
            code: codeMinus1,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: currentStep,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'replayed' });
          }
        });

        it('returns replayed when step + 1 code is presented and lastUsedStep === stepPlus1', () => {
          const res = verifyTotp({
            code: codePlus1,
            secret: RFC_KEY_BASE32,
            now: baseDate,
            lastUsedStep: stepPlus1,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'code', reason: 'replayed' });
          }
        });
      });
    });
  });

  describe('buildTotpUri', () => {
    it('generates correct URI format for simple ASCII issuer, account, secret', () => {
      const uri = buildTotpUri({
        issuer: 'Krona',
        account: 'alice',
        secret: RFC_KEY_BASE32,
      });

      expect(uri).toBe(
        `otpauth://totp/Krona:alice?secret=${RFC_KEY_BASE32}&issuer=Krona&algorithm=SHA1&digits=6&period=30`,
      );
    });

    it('URL-encodes space and "@" in issuer and account', () => {
      const uri = buildTotpUri({
        issuer: 'Krona Team',
        account: 'alice@example.com',
        secret: RFC_KEY_BASE32,
      });

      expect(uri).toBe(
        `otpauth://totp/Krona%20Team:alice%40example.com?secret=${RFC_KEY_BASE32}&issuer=Krona%20Team&algorithm=SHA1&digits=6&period=30`,
      );
      expect(uri).not.toContain('Krona Team');
      expect(uri).toContain('Krona%20Team');
      expect(uri).toContain('alice%40example.com');
    });

    it('URL-encodes cyrillic and unicode characters in issuer and account', () => {
      const uri = buildTotpUri({
        issuer: 'Крона Бизнес',
        account: 'иван@крона.рф',
        secret: RFC_KEY_BASE32,
      });

      const encodedIssuer = encodeURIComponent('Крона Бизнес');
      const encodedAccount = encodeURIComponent('иван@крона.рф');

      expect(uri).toBe(
        `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${RFC_KEY_BASE32}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`,
      );
    });

    it('URL-encodes special punctuation like colon or slash in account/issuer', () => {
      const uri = buildTotpUri({
        issuer: 'Org:Name/Sub',
        account: 'user:admin',
        secret: RFC_KEY_BASE32,
      });

      expect(uri).toContain(encodeURIComponent('Org:Name/Sub'));
      expect(uri).toContain(encodeURIComponent('user:admin'));
    });
  });

  describe('source code hygiene', () => {
    const sourceFilePath = resolve(__dirname, '../src/totp.ts');
    const sourceContent = readFileSync(sourceFilePath, 'utf8');

    it('does not contain Math.random function calls in executable code', () => {
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bMath\.random\s*\(/);
    });

    it('contains required JSDoc warning about Math.random being unsuitable', () => {
      expect(sourceContent).toMatch(/Math\.random/);
    });

    it('mentions lastUsedStep in JSDoc for verifyTotp', () => {
      expect(sourceContent).toMatch(/lastUsedStep/);
    });
  });
});
