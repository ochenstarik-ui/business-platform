import { describe, expect, it } from 'vitest';
import {
  TRUSTED_DEVICE_TTL_MS,
  TRUSTED_DEVICE_MAX_PER_USER,
  hashDeviceFingerprint,
  decideSecondFactor,
  selectDevicesToForget,
  ValidationError,
  isOk,
  isErr,
  type TrustedDeviceRecord,
} from '../src/index';

describe('packages/core trusted device (FND-CORE-37)', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  // Опорное время для стабильных тестов: 2026-09-16T12:00:00.000Z
  const BASE_TIME = 1_799_041_200_000;

  // Валидные хеши для использования в тестах
  const VALID_HASH_1 = 'a'.repeat(64);
  const VALID_HASH_2 = 'b'.repeat(64);
  const VALID_HASH_3 = '0'.repeat(64);
  const VALID_HASH_MIXED = 'abcdef0123456789'.padEnd(64, '0');

  describe('constants and exports', () => {
    it('exports TRUSTED_DEVICE_TTL_MS exactly equal to 30 days in ms', () => {
      expect(TRUSTED_DEVICE_TTL_MS).toBe(30 * MS_PER_DAY);
      expect(TRUSTED_DEVICE_TTL_MS).toBe(2_592_000_000);
    });

    it('exports TRUSTED_DEVICE_MAX_PER_USER exactly equal to 10', () => {
      expect(TRUSTED_DEVICE_MAX_PER_USER).toBe(10);
    });

    it('exports hashDeviceFingerprint as a function', () => {
      expect(typeof hashDeviceFingerprint).toBe('function');
    });

    it('exports decideSecondFactor as a function', () => {
      expect(typeof decideSecondFactor).toBe('function');
    });

    it('exports selectDevicesToForget as a function', () => {
      expect(typeof selectDevicesToForget).toBe('function');
    });
  });

  describe('hashDeviceFingerprint: input validation and canonicalization', () => {
    describe('non-string input', () => {
      const nonStringInputs: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        {},
        [],
        Symbol('test'),
        () => ({}),
      ];

      it.each(nonStringInputs)('rejects non-string input: %s', (badInput) => {
        // @ts-expect-error testing invalid input types
        const res = hashDeviceFingerprint(badInput);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });
    });

    describe('string length validation (must be exactly 64 chars)', () => {
      it('rejects empty string', () => {
        const res = hashDeviceFingerprint('');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });

      it('rejects string shorter than 64 chars', () => {
        const res = hashDeviceFingerprint('a'.repeat(63));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });

      it('rejects string longer than 64 chars', () => {
        const res = hashDeviceFingerprint('a'.repeat(65));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });

      it('accepts exactly 64 valid hex chars', () => {
        const res = hashDeviceFingerprint(VALID_HASH_1);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(VALID_HASH_1);
        }
      });
    });

    describe('hex character validation (0-9 and a-f)', () => {
      it('rejects non-hex letters like g-z', () => {
        const badHash = 'g'.repeat(64);
        const res = hashDeviceFingerprint(badHash);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });

      it('rejects special characters and spaces', () => {
        const badHash = '-'.padEnd(64, '0');
        const res = hashDeviceFingerprint(badHash);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fingerprint', reason: 'invalid_type' });
        }
      });

      it('accepts mixed valid digits and lowercase hex', () => {
        const res = hashDeviceFingerprint(VALID_HASH_MIXED);
        expect(isOk(res)).toBe(true);
      });
    });

    describe('canonicalization: lowercase conversion', () => {
      it('converts uppercase letters to lowercase', () => {
        const upperHash = 'ABCDEF'.padEnd(64, '0');
        const res = hashDeviceFingerprint(upperHash);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('abcdef' + '0'.repeat(58));
          expect(res.value).toBe(res.value.toLowerCase());
        }
      });

      it('preserves already lowercase hash', () => {
        const res = hashDeviceFingerprint(VALID_HASH_MIXED);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(VALID_HASH_MIXED);
        }
      });

      it('converts mixed case hash to lowercase', () => {
        const mixedHash = 'AaBbCcDd'.padEnd(64, '0');
        const res = hashDeviceFingerprint(mixedHash);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('aabbccdd' + '0'.repeat(56));
        }
      });
    });
  });

  describe('decideSecondFactor: input validation and strict order', () => {
    describe('1. devices is not an array', () => {
      const nonArrayInputs: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
        { 0: 'not-an-array' },
      ];

      it.each(nonArrayInputs)('rejects non-array devices: %s', (badDevices) => {
        const res = decideSecondFactor({
          devices: badDevices,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });
    });

    describe('2. deviceHash validation (via hashDeviceFingerprint)', () => {
      it('rejects non-string deviceHash', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: 123 as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'deviceHash', reason: 'invalid_type' });
        }
      });

      it('rejects deviceHash with wrong length', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: 'a'.repeat(63),
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'deviceHash', reason: 'invalid_type' });
        }
      });

      it('rejects deviceHash with invalid hex characters', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: 'g'.repeat(64),
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'deviceHash', reason: 'invalid_type' });
        }
      });
    });

    describe('3. now is not a valid Date', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
        [],
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s', (badNow) => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: VALID_HASH_1,
          now: badNow as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });
    });

    describe('4. invalid record in devices array', () => {
      it('rejects null record in devices array', () => {
        const res = decideSecondFactor({
          devices: [null] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with missing id field', () => {
        const record = {
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with non-string id', () => {
        const record = {
          id: 123,
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with non-string deviceHash', () => {
        const record = {
          id: 'dev1',
          deviceHash: 123,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with invalid trustedAt Date', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(NaN),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with invalid lastUsedAt Date', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: 'not-a-date' as unknown,
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with invalid revokedAt Date (not null and not valid Date)', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: 'invalid' as unknown,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with revokedAt as NaN Date', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: new Date(NaN),
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('accepts record with valid revokedAt as null', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts record with valid revokedAt as Date', () => {
        const record = {
          id: 'dev1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = decideSecondFactor({
          devices: [record] as unknown,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('validation order: strict precedence', () => {
      it('rejects devices array first, before checking deviceHash', () => {
        const res = decideSecondFactor({
          devices: 'not-array' as unknown,
          deviceHash: 'invalid-hash',
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('devices');
        }
      });

      it('rejects deviceHash before now when both invalid', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: 'invalid' as unknown,
          now: 'invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('deviceHash');
        }
      });

      it('rejects now when devices and deviceHash are valid but now is invalid', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: VALID_HASH_1,
          now: 'invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('now');
        }
      });

      it('rejects record validation after all input validation passes', () => {
        const badRecord = { id: 123 } as unknown;
        const res = decideSecondFactor({
          devices: [badRecord],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details.field).toBe('devices');
        }
      });
    });
  });

  describe('decideSecondFactor: decision logic', () => {
    const baseRecord = (hash: string, trusted: boolean = true): TrustedDeviceRecord => ({
      id: 'dev-1',
      deviceHash: hash,
      trustedAt: new Date(BASE_TIME),
      lastUsedAt: new Date(BASE_TIME),
      revokedAt: trusted ? null : new Date(BASE_TIME + 1000),
    });

    describe('unknown_device: no matching deviceHash in devices array', () => {
      it('returns second_factor_required with reason unknown_device when devices array is empty', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('second_factor_required');
          expect(res.value.reason).toBe('unknown_device');
        }
      });

      it('returns second_factor_required with reason unknown_device when no hash matches', () => {
        const devices = [baseRecord(VALID_HASH_1), baseRecord(VALID_HASH_2)];
        const res = decideSecondFactor({
          devices,
          deviceHash: VALID_HASH_3,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('second_factor_required');
          expect(res.value.reason).toBe('unknown_device');
        }
      });

      it('returns frozen result object for unknown_device', () => {
        const res = decideSecondFactor({
          devices: [],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });
    });

    describe('revoked: device found but revokedAt is not null', () => {
      it('returns second_factor_required with reason revoked when device is revoked', () => {
        const revokedRecord: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = decideSecondFactor({
          devices: [revokedRecord],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('second_factor_required');
          expect(res.value.reason).toBe('revoked');
        }
      });

      it('returns revoked reason even if device is technically still within TTL', () => {
        const revokedRecord: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = decideSecondFactor({
          devices: [revokedRecord],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.reason).toBe('revoked');
        }
      });

      it('prioritizes revoked over expired when device is both revoked and expired', () => {
        const revokedAndExpiredRecord: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const now = new Date(BASE_TIME + TRUSTED_DEVICE_TTL_MS + 1000);
        const res = decideSecondFactor({
          devices: [revokedAndExpiredRecord],
          deviceHash: VALID_HASH_1,
          now,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.reason).toBe('revoked');
        }
      });
    });

    describe('expired: device found, not revoked, but now >= trustedAt + TRUSTED_DEVICE_TTL_MS', () => {
      it('returns second_factor_required with reason expired exactly at TTL boundary', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const expiresAt = BASE_TIME + TRUSTED_DEVICE_TTL_MS;
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now: new Date(expiresAt),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('second_factor_required');
          expect(res.value.reason).toBe('expired');
        }
      });

      it('returns expired reason exactly 1 ms past TTL boundary', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const expiresAt = BASE_TIME + TRUSTED_DEVICE_TTL_MS;
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now: new Date(expiresAt + 1),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.reason).toBe('expired');
        }
      });

      it('returns expired after TTL by many days', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const now = new Date(BASE_TIME + TRUSTED_DEVICE_TTL_MS + 10 * MS_PER_DAY);
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.reason).toBe('expired');
        }
      });
    });

    describe('trusted: device found, not revoked, within TTL', () => {
      it('returns trusted at moment of trustedAt (0 ms elapsed)', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('trusted');
          if (res.value.outcome === 'trusted') {
            expect(res.value.expiresAt.getTime()).toBe(BASE_TIME + TRUSTED_DEVICE_TTL_MS);
          }
        }
      });

      it('returns trusted at 1 ms before TTL boundary', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const now = new Date(BASE_TIME + TRUSTED_DEVICE_TTL_MS - 1);
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('trusted');
        }
      });

      it('returns trusted at midpoint of TTL (15 days)', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const now = new Date(BASE_TIME + 15 * MS_PER_DAY);
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('trusted');
          if (res.value.outcome === 'trusted') {
            expect(res.value.expiresAt.getTime()).toBe(BASE_TIME + TRUSTED_DEVICE_TTL_MS);
          }
        }
      });

      it('returns expiresAt as correct Date instance, not identical to trustedAt', () => {
        const trustedAtDate = new Date(BASE_TIME);
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: trustedAtDate,
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok && res.value.outcome === 'trusted') {
          expect(res.value.expiresAt).toBeInstanceOf(Date);
          expect(res.value.expiresAt).not.toBe(trustedAtDate);
          expect(res.value.expiresAt).not.toBe(record.trustedAt);
        }
      });

      it('returns frozen result object for trusted outcome', () => {
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: VALID_HASH_1,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });
    });

    describe('device selection: matching deviceHash among multiple records', () => {
      it('selects correct device from array of multiple devices with different hashes', () => {
        const devices: TrustedDeviceRecord[] = [
          {
            id: 'dev-1',
            deviceHash: VALID_HASH_1,
            trustedAt: new Date(BASE_TIME),
            lastUsedAt: new Date(BASE_TIME),
            revokedAt: new Date(BASE_TIME + 1000),
          },
          {
            id: 'dev-2',
            deviceHash: VALID_HASH_2,
            trustedAt: new Date(BASE_TIME),
            lastUsedAt: new Date(BASE_TIME),
            revokedAt: null,
          },
        ];
        const res = decideSecondFactor({
          devices,
          deviceHash: VALID_HASH_2,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('trusted');
        }
      });

      it('uses first matching deviceHash when multiple records have same hash', () => {
        const devices: TrustedDeviceRecord[] = [
          {
            id: 'dev-1',
            deviceHash: VALID_HASH_1,
            trustedAt: new Date(BASE_TIME),
            lastUsedAt: new Date(BASE_TIME),
            revokedAt: null,
          },
          {
            id: 'dev-2',
            deviceHash: VALID_HASH_1,
            trustedAt: new Date(BASE_TIME + 1000),
            lastUsedAt: new Date(BASE_TIME + 1000),
            revokedAt: null,
          },
        ];
        const res = decideSecondFactor({
          devices,
          deviceHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok && res.value.outcome === 'trusted') {
          expect(res.value.expiresAt.getTime()).toBe(BASE_TIME + TRUSTED_DEVICE_TTL_MS);
        }
      });
    });

    describe('device hash canonicalization', () => {
      it('matches uppercase deviceHash after converting to lowercase', () => {
        const upperHash = 'ABCDEF'.padEnd(64, '0');
        const lowerHash = 'abcdef' + '0'.repeat(58);
        const record: TrustedDeviceRecord = {
          id: 'dev-1',
          deviceHash: lowerHash,
          trustedAt: new Date(BASE_TIME),
          lastUsedAt: new Date(BASE_TIME),
          revokedAt: null,
        };
        const res = decideSecondFactor({
          devices: [record],
          deviceHash: upperHash as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.outcome).toBe('trusted');
        }
      });
    });
  });

  describe('selectDevicesToForget: input validation', () => {
    describe('1. devices is not an array', () => {
      const nonArrayInputs: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
      ];

      it.each(nonArrayInputs)('rejects non-array devices: %s', (badDevices) => {
        const res = selectDevicesToForget({
          devices: badDevices,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });
    });

    describe('2. now is not a valid Date', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s', (badNow) => {
        const res = selectDevicesToForget({
          devices: [],
          now: badNow as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });
    });

    describe('3. invalid record in devices array', () => {
      it('rejects null record in devices array', () => {
        const res = selectDevicesToForget({
          devices: [null] as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with missing id', () => {
        const res = selectDevicesToForget({
          devices: [
            {
              deviceHash: VALID_HASH_1,
              trustedAt: new Date(BASE_TIME),
              lastUsedAt: new Date(BASE_TIME),
              revokedAt: null,
            },
          ] as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });

      it('rejects record with invalid trustedAt', () => {
        const res = selectDevicesToForget({
          devices: [
            {
              id: 'dev-1',
              deviceHash: VALID_HASH_1,
              trustedAt: new Date(NaN),
              lastUsedAt: new Date(BASE_TIME),
              revokedAt: null,
            },
          ] as unknown,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'devices', reason: 'invalid_type' });
        }
      });
    });
  });

  describe('selectDevicesToForget: selection logic', () => {
    const makeRecord = (id: string, trustedAt: number, lastUsedAt: number, revoked: boolean = false): TrustedDeviceRecord => ({
      id,
      deviceHash: VALID_HASH_1,
      trustedAt: new Date(trustedAt),
      lastUsedAt: new Date(lastUsedAt),
      revokedAt: revoked ? new Date(trustedAt + 1000) : null,
    });

    describe('revoked and expired devices are always included', () => {
      it('returns empty array when all devices are active and within limit', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME),
          makeRecord('dev-2', BASE_TIME, BASE_TIME + 1000),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(0);
        }
      });

      it('includes all revoked devices regardless of age', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, true),
          makeRecord('dev-2', BASE_TIME - 10 * MS_PER_DAY, BASE_TIME - 10 * MS_PER_DAY, true),
          makeRecord('dev-3', BASE_TIME, BASE_TIME, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('dev-1');
          expect(res.value).toContain('dev-2');
          expect(res.value).not.toContain('dev-3');
        }
      });

      it('includes all expired devices (now >= trustedAt + TTL)', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, false),
          makeRecord('dev-2', BASE_TIME - TRUSTED_DEVICE_TTL_MS, BASE_TIME - TRUSTED_DEVICE_TTL_MS, false),
          makeRecord('dev-3', BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).not.toContain('dev-1');
          expect(res.value).toContain('dev-2');
          expect(res.value).toContain('dev-3');
        }
      });

      it('expires device exactly at TTL boundary', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME + TRUSTED_DEVICE_TTL_MS),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('dev-1');
        }
      });

      it('device is not expired 1 ms before TTL boundary', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME + TRUSTED_DEVICE_TTL_MS - 1),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).not.toContain('dev-1');
        }
      });
    });

    describe('excess device selection: least recently used (LRU) by lastUsedAt', () => {
      it('selects oldest device by lastUsedAt when count exceeds limit', () => {
        const devices: TrustedDeviceRecord[] = [];
        for (let i = 0; i < TRUSTED_DEVICE_MAX_PER_USER + 1; i += 1) {
          devices.push(makeRecord(`dev-${i}`, BASE_TIME, BASE_TIME + i * 1000, false));
        }
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('dev-0');
          expect(res.value).not.toContain('dev-10');
        }
      });

      it('selects multiple oldest devices when excess is large', () => {
        const devices: TrustedDeviceRecord[] = [];
        for (let i = 0; i < TRUSTED_DEVICE_MAX_PER_USER + 5; i += 1) {
          devices.push(makeRecord(`dev-${i}`, BASE_TIME, BASE_TIME + i * 1000, false));
        }
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(5);
          expect(res.value).toContain('dev-0');
          expect(res.value).toContain('dev-4');
          expect(res.value).not.toContain('dev-5');
        }
      });

      it('does not select any devices when active count equals limit exactly', () => {
        const devices: TrustedDeviceRecord[] = [];
        for (let i = 0; i < TRUSTED_DEVICE_MAX_PER_USER; i += 1) {
          devices.push(makeRecord(`dev-${i}`, BASE_TIME, BASE_TIME + i * 1000, false));
        }
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(0);
        }
      });

      it('counts only active (non-revoked, non-expired) devices toward limit', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, false),
          makeRecord('dev-2', BASE_TIME, BASE_TIME, true),
          makeRecord('dev-3', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('dev-4', BASE_TIME, BASE_TIME + 2000, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('dev-1');
          expect(res.value).toContain('dev-2');
          expect(res.value).not.toContain('dev-3');
          expect(res.value).not.toContain('dev-4');
        }
      });
    });

    describe('tiebreaker: ID ordering when lastUsedAt is equal', () => {
      it('selects devices by ID in ascending order when lastUsedAt is equal', () => {
        const devices: TrustedDeviceRecord[] = [];
        const lastUsedTime = BASE_TIME + 1000;
        for (let i = TRUSTED_DEVICE_MAX_PER_USER + 1; i >= 0; i -= 1) {
          devices.push(makeRecord(`dev-${i.toString().padStart(2, '0')}`, BASE_TIME, lastUsedTime, false));
        }
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(2);
          expect(res.value).toContain('dev-00');
          expect(res.value).toContain('dev-01');
        }
      });

      it('uses ID ordering for multiple devices with same lastUsedAt', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('zebra', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('apple', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('mango', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('banana', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('cherry', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('delta', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('echo', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('foxtrot', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('golf', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('hotel', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('india', BASE_TIME, BASE_TIME + 1000, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(1);
          expect(res.value).toContain('apple');
        }
      });
    });

    describe('result immutability', () => {
      it('returns a frozen array', () => {
        const devices: TrustedDeviceRecord[] = [makeRecord('dev-1', BASE_TIME, BASE_TIME, true)];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });

      it('does not contain duplicate IDs', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, true),
          makeRecord('dev-1', BASE_TIME, BASE_TIME, false),
          makeRecord('dev-2', BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, BASE_TIME, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          const count = res.value.filter((id) => id === 'dev-1').length;
          expect(count).toBe(1);
        }
      });

      it('does not mutate input devices array', () => {
        const inputDevices: TrustedDeviceRecord[] = [
          makeRecord('dev-1', BASE_TIME, BASE_TIME, true),
        ];
        const originalLength = inputDevices.length;
        selectDevicesToForget({
          devices: inputDevices,
          now: new Date(BASE_TIME),
        });
        expect(inputDevices).toHaveLength(originalLength);
      });
    });

    describe('complex scenarios: mix of revoked, expired, and excess', () => {
      it('handles mix of revoked, expired, and excess active devices', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('revoked-1', BASE_TIME, BASE_TIME, true),
          makeRecord('revoked-2', BASE_TIME, BASE_TIME + 1000, true),
          makeRecord('expired-1', BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, BASE_TIME - TRUSTED_DEVICE_TTL_MS - 1000, false),
          makeRecord('active-1', BASE_TIME, BASE_TIME + 100, false),
          makeRecord('active-2', BASE_TIME, BASE_TIME + 200, false),
          makeRecord('active-3', BASE_TIME, BASE_TIME + 300, false),
          makeRecord('active-4', BASE_TIME, BASE_TIME + 400, false),
          makeRecord('active-5', BASE_TIME, BASE_TIME + 500, false),
          makeRecord('active-6', BASE_TIME, BASE_TIME + 600, false),
          makeRecord('active-7', BASE_TIME, BASE_TIME + 700, false),
          makeRecord('active-8', BASE_TIME, BASE_TIME + 800, false),
          makeRecord('active-9', BASE_TIME, BASE_TIME + 900, false),
          makeRecord('active-10', BASE_TIME, BASE_TIME + 1000, false),
          makeRecord('active-11', BASE_TIME, BASE_TIME + 1100, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('revoked-1');
          expect(res.value).toContain('revoked-2');
          expect(res.value).toContain('expired-1');
          expect(res.value).toContain('active-1');
          expect(res.value).not.toContain('active-11');
        }
      });

      it('correctly sorts excess devices even when revoked/expired are removed first', () => {
        const devices: TrustedDeviceRecord[] = [
          makeRecord('rev-1', BASE_TIME, BASE_TIME + 1000000, true),
          makeRecord('act-1', BASE_TIME, BASE_TIME + 1, false),
          makeRecord('act-2', BASE_TIME, BASE_TIME + 2, false),
          makeRecord('act-3', BASE_TIME, BASE_TIME + 3, false),
          makeRecord('act-4', BASE_TIME, BASE_TIME + 4, false),
          makeRecord('act-5', BASE_TIME, BASE_TIME + 5, false),
          makeRecord('act-6', BASE_TIME, BASE_TIME + 6, false),
          makeRecord('act-7', BASE_TIME, BASE_TIME + 7, false),
          makeRecord('act-8', BASE_TIME, BASE_TIME + 8, false),
          makeRecord('act-9', BASE_TIME, BASE_TIME + 9, false),
          makeRecord('act-10', BASE_TIME, BASE_TIME + 10, false),
          makeRecord('act-11', BASE_TIME, BASE_TIME + 11, false),
        ];
        const res = selectDevicesToForget({
          devices,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toContain('rev-1');
          expect(res.value).toContain('act-1');
          expect(res.value).not.toContain('act-11');
        }
      });
    });
  });
});
