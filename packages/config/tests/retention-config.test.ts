import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  RETENTION_ENV,
  ATTACHMENT_RETENTION_ENV,
  DEFAULT_RETENTION_DAYS,
  DEFAULT_ATTACHMENT_RETENTION_DAYS,
  DEFAULT_TRASH_RETENTION_DAYS,
  DEFAULT_ATTACHMENT_TRASH_RETENTION_DAYS,
  DEFAULT_ORPHAN_GRACE_HOURS,
  DEFAULT_ATTACHMENT_ORPHAN_GRACE_HOURS,
  RETENTION_DAYS_MIN,
  RETENTION_DAYS_MAX,
  ATTACHMENT_RETENTION_DAYS_MIN,
  ATTACHMENT_RETENTION_DAYS_MAX,
  TRASH_RETENTION_DAYS_MIN,
  TRASH_RETENTION_DAYS_MAX,
  ATTACHMENT_TRASH_RETENTION_DAYS_MIN,
  ATTACHMENT_TRASH_RETENTION_DAYS_MAX,
  ORPHAN_GRACE_HOURS_MIN,
  ORPHAN_GRACE_HOURS_MAX,
  ATTACHMENT_ORPHAN_GRACE_HOURS_MIN,
  ATTACHMENT_ORPHAN_GRACE_HOURS_MAX,
  MS_PER_HOUR,
  MS_PER_DAY,
  DEFAULT_RETENTION_MS,
  DEFAULT_TRASH_RETENTION_MS,
  DEFAULT_ORPHAN_GRACE_MS,
  DEFAULT_RETENTION_CONFIG,
  readRetentionConfig,
  readAttachmentRetentionConfig,
  type RetentionConfig,
  type AttachmentRetentionConfig,
} from '../src/index.js';

describe('FND-CFG-25 — attachment retention configuration parsing and validation', () => {
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): { field: unknown; reason: unknown; [key: string]: unknown } {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  // Exact core constants written explicitly as literal numbers without importing from core
  const CORE_ATTACHMENT_RETENTION_MS = 31_536_000_000; // 365 days in ms
  const CORE_ATTACHMENT_TRASH_RETENTION_MS = 2_592_000_000; // 30 days in ms
  const CORE_ATTACHMENT_ORPHAN_GRACE_MS = 86_400_000; // 24 hours in ms

  const EXPECTED_ENV_MAPPING = {
    retentionDays: 'ATTACHMENT_RETENTION_DAYS',
    trashRetentionDays: 'ATTACHMENT_TRASH_RETENTION_DAYS',
    orphanGraceHours: 'ATTACHMENT_ORPHAN_GRACE_HOURS',
  };

  describe('1. Constants, exports and aliases', () => {
    it('exports RETENTION_ENV matching exact environment variable names', () => {
      expect(RETENTION_ENV).toEqual(EXPECTED_ENV_MAPPING);
      expect(Object.isFrozen(RETENTION_ENV)).toBe(true);
    });

    it('exports ATTACHMENT_RETENTION_ENV alias equal to RETENTION_ENV', () => {
      expect(ATTACHMENT_RETENTION_ENV).toBe(RETENTION_ENV);
    });

    it('exports default day/hour constants', () => {
      expect(DEFAULT_RETENTION_DAYS).toBe(365);
      expect(DEFAULT_ATTACHMENT_RETENTION_DAYS).toBe(365);
      expect(DEFAULT_TRASH_RETENTION_DAYS).toBe(30);
      expect(DEFAULT_ATTACHMENT_TRASH_RETENTION_DAYS).toBe(30);
      expect(DEFAULT_ORPHAN_GRACE_HOURS).toBe(24);
      expect(DEFAULT_ATTACHMENT_ORPHAN_GRACE_HOURS).toBe(24);
    });

    it('exports bound constants matching specification', () => {
      expect(RETENTION_DAYS_MIN).toBe(1);
      expect(RETENTION_DAYS_MAX).toBe(3650);
      expect(ATTACHMENT_RETENTION_DAYS_MIN).toBe(1);
      expect(ATTACHMENT_RETENTION_DAYS_MAX).toBe(3650);

      expect(TRASH_RETENTION_DAYS_MIN).toBe(1);
      expect(TRASH_RETENTION_DAYS_MAX).toBe(365);
      expect(ATTACHMENT_TRASH_RETENTION_DAYS_MIN).toBe(1);
      expect(ATTACHMENT_TRASH_RETENTION_DAYS_MAX).toBe(365);

      expect(ORPHAN_GRACE_HOURS_MIN).toBe(1);
      expect(ORPHAN_GRACE_HOURS_MAX).toBe(720);
      expect(ATTACHMENT_ORPHAN_GRACE_HOURS_MIN).toBe(1);
      expect(ATTACHMENT_ORPHAN_GRACE_HOURS_MAX).toBe(720);
    });

    it('exports time multiplier constants', () => {
      expect(MS_PER_HOUR).toBe(3_600_000);
      expect(MS_PER_DAY).toBe(86_400_000);
      expect(MS_PER_DAY).toBe(24 * MS_PER_HOUR);
    });

    it('exports default millisecond constants matching exact numerical values from core', () => {
      expect(DEFAULT_RETENTION_MS).toBe(CORE_ATTACHMENT_RETENTION_MS);
      expect(DEFAULT_RETENTION_MS).toBe(31_536_000_000);

      expect(DEFAULT_TRASH_RETENTION_MS).toBe(CORE_ATTACHMENT_TRASH_RETENTION_MS);
      expect(DEFAULT_TRASH_RETENTION_MS).toBe(2_592_000_000);

      expect(DEFAULT_ORPHAN_GRACE_MS).toBe(CORE_ATTACHMENT_ORPHAN_GRACE_MS);
      expect(DEFAULT_ORPHAN_GRACE_MS).toBe(86_400_000);
    });

    it('exports DEFAULT_RETENTION_CONFIG as frozen object with core millisecond defaults', () => {
      expect(DEFAULT_RETENTION_CONFIG).toEqual({
        retentionMs: 31_536_000_000,
        trashRetentionMs: 2_592_000_000,
        orphanGraceMs: 86_400_000,
      });
      expect(Object.isFrozen(DEFAULT_RETENTION_CONFIG)).toBe(true);
    });

    it('exports readRetentionConfig as function and readAttachmentRetentionConfig as its alias', () => {
      expect(typeof readRetentionConfig).toBe('function');
      expect(readAttachmentRetentionConfig).toBe(readRetentionConfig);
    });

    it('returns config satisfying RetentionConfig / AttachmentRetentionConfig type structure', () => {
      const result = readRetentionConfig({});
      const config: RetentionConfig = expectOk(result);
      const aliasConfig: AttachmentRetentionConfig = config;
      expect(typeof aliasConfig.retentionMs).toBe('number');
      expect(typeof aliasConfig.trashRetentionMs).toBe('number');
      expect(typeof aliasConfig.orphanGraceMs).toBe('number');
    });
  });

  describe('2. Default values and missing values fallback', () => {
    it('returns exact defaults for empty env object', () => {
      const result = readRetentionConfig({});
      const config = expectOk(result);
      expect(config.retentionMs).toBe(CORE_ATTACHMENT_RETENTION_MS);
      expect(config.trashRetentionMs).toBe(CORE_ATTACHMENT_TRASH_RETENTION_MS);
      expect(config.orphanGraceMs).toBe(CORE_ATTACHMENT_ORPHAN_GRACE_MS);
    });

    it('returns exact defaults when called without arguments (undefined env)', () => {
      const result = readRetentionConfig(undefined);
      const config = expectOk(result);
      expect(config.retentionMs).toBe(31_536_000_000);
      expect(config.trashRetentionMs).toBe(2_592_000_000);
      expect(config.orphanGraceMs).toBe(86_400_000);
    });

    it('returns exact defaults when env properties are explicitly undefined', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: undefined,
        ATTACHMENT_TRASH_RETENTION_DAYS: undefined,
        ATTACHMENT_ORPHAN_GRACE_HOURS: undefined,
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(31_536_000_000);
      expect(config.trashRetentionMs).toBe(2_592_000_000);
      expect(config.orphanGraceMs).toBe(86_400_000);
    });

    it('returns exact defaults when all env properties are null', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: null,
        ATTACHMENT_TRASH_RETENTION_DAYS: null,
        ATTACHMENT_ORPHAN_GRACE_HOURS: null,
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(31_536_000_000);
      expect(config.trashRetentionMs).toBe(2_592_000_000);
      expect(config.orphanGraceMs).toBe(86_400_000);
    });

    it('returns default when only ATTACHMENT_RETENTION_DAYS is null and others are valid custom values', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: null,
        ATTACHMENT_TRASH_RETENTION_DAYS: '15',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '12',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(31_536_000_000); // 365 days
      expect(config.trashRetentionMs).toBe(15 * 86_400_000);
      expect(config.orphanGraceMs).toBe(12 * 3_600_000);
    });

    it('returns default when only ATTACHMENT_TRASH_RETENTION_DAYS is null and others are valid custom values', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '100',
        ATTACHMENT_TRASH_RETENTION_DAYS: null,
        ATTACHMENT_ORPHAN_GRACE_HOURS: '48',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(100 * 86_400_000);
      expect(config.trashRetentionMs).toBe(2_592_000_000); // 30 days
      expect(config.orphanGraceMs).toBe(48 * 3_600_000);
    });

    it('returns default when only ATTACHMENT_ORPHAN_GRACE_HOURS is null and others are valid custom values', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '60',
        ATTACHMENT_TRASH_RETENTION_DAYS: '20',
        ATTACHMENT_ORPHAN_GRACE_HOURS: null,
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(60 * 86_400_000);
      expect(config.trashRetentionMs).toBe(20 * 86_400_000);
      expect(config.orphanGraceMs).toBe(86_400_000); // 24 hours
    });

    it('treats empty strings and whitespace-only strings as absent, falling back to defaults', () => {
      const whitespaceVariants = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        ' \t \r\n ',
        String.fromCharCode(9),
        `  ${String.fromCharCode(9)}  `,
      ];

      for (const val of whitespaceVariants) {
        const result = readRetentionConfig({
          ATTACHMENT_RETENTION_DAYS: val,
          ATTACHMENT_TRASH_RETENTION_DAYS: val,
          ATTACHMENT_ORPHAN_GRACE_HOURS: val,
        });
        const config = expectOk(result);
        expect(config.retentionMs).toBe(CORE_ATTACHMENT_RETENTION_MS);
        expect(config.trashRetentionMs).toBe(CORE_ATTACHMENT_TRASH_RETENTION_MS);
        expect(config.orphanGraceMs).toBe(CORE_ATTACHMENT_ORPHAN_GRACE_MS);
      }
    });

    it('falls back to default when whitespace-only string is passed to individual variables', () => {
      const result1 = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '   ',
        ATTACHMENT_TRASH_RETENTION_DAYS: '10',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '5',
      });
      const config1 = expectOk(result1);
      expect(config1.retentionMs).toBe(31_536_000_000);
      expect(config1.trashRetentionMs).toBe(10 * 86_400_000);
      expect(config1.orphanGraceMs).toBe(5 * 3_600_000);

      const result2 = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '50',
        ATTACHMENT_TRASH_RETENTION_DAYS: '\t\n',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '5',
      });
      const config2 = expectOk(result2);
      expect(config2.retentionMs).toBe(50 * 86_400_000);
      expect(config2.trashRetentionMs).toBe(2_592_000_000);
      expect(config2.orphanGraceMs).toBe(5 * 3_600_000);

      const result3 = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '50',
        ATTACHMENT_TRASH_RETENTION_DAYS: '10',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '',
      });
      const config3 = expectOk(result3);
      expect(config3.retentionMs).toBe(50 * 86_400_000);
      expect(config3.trashRetentionMs).toBe(10 * 86_400_000);
      expect(config3.orphanGraceMs).toBe(86_400_000);
    });

    it('freezes returned configuration object', () => {
      const result = readRetentionConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Valid custom configurations and conversion', () => {
    it('correctly converts custom values to milliseconds using integer multiplication', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '180',
        ATTACHMENT_TRASH_RETENTION_DAYS: '45',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '72',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(180 * 86_400_000);
      expect(config.trashRetentionMs).toBe(45 * 86_400_000);
      expect(config.orphanGraceMs).toBe(72 * 3_600_000);
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('trims leading and trailing whitespace around valid integer strings', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '  200  ',
        ATTACHMENT_TRASH_RETENTION_DAYS: '\t50\n',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '  48  ',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(200 * 86_400_000);
      expect(config.trashRetentionMs).toBe(50 * 86_400_000);
      expect(config.orphanGraceMs).toBe(48 * 3_600_000);
    });

    it('accepts leading plus sign for positive integers', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '+300',
        ATTACHMENT_TRASH_RETENTION_DAYS: '+25',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '+12',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(300 * 86_400_000);
      expect(config.trashRetentionMs).toBe(25 * 86_400_000);
      expect(config.orphanGraceMs).toBe(12 * 3_600_000);
    });

    it('accepts trimmed values with leading plus sign', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '  +100  ',
        ATTACHMENT_TRASH_RETENTION_DAYS: '  +10  ',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '  +6  ',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(100 * 86_400_000);
      expect(config.trashRetentionMs).toBe(10 * 86_400_000);
      expect(config.orphanGraceMs).toBe(6 * 3_600_000);
    });
  });

  describe('4. Boundaries for ATTACHMENT_RETENTION_DAYS: [1 .. 3650]', () => {
    it('accepts lower boundary: 1 day (with trash set <= 1)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '1',
        ATTACHMENT_TRASH_RETENTION_DAYS: '1',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(1 * 86_400_000);
      expect(config.trashRetentionMs).toBe(1 * 86_400_000);
    });

    it('accepts lower boundary with leading plus: +1 day', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '+1',
        ATTACHMENT_TRASH_RETENTION_DAYS: '+1',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(86_400_000);
    });

    it('accepts upper boundary: 3650 days', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '3650',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(3650 * 86_400_000);
      expect(config.trashRetentionMs).toBe(CORE_ATTACHMENT_TRASH_RETENTION_MS);
    });

    it('accepts upper boundary with leading plus: +3650 days', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '+3650',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(3650 * 86_400_000);
    });

    it('rejects below lower boundary: 0 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '0',
        ATTACHMENT_TRASH_RETENTION_DAYS: '0', // both 0, but retention fails first
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative value: -1 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 3651 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '3651',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large out-of-bounds value: 100000 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '100000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('5. Boundaries for ATTACHMENT_TRASH_RETENTION_DAYS: [1 .. 365]', () => {
    it('accepts lower boundary: 1 day', () => {
      const result = readRetentionConfig({
        ATTACHMENT_TRASH_RETENTION_DAYS: '1',
      });
      const config = expectOk(result);
      expect(config.trashRetentionMs).toBe(1 * 86_400_000);
    });

    it('accepts lower boundary with leading plus: +1 day', () => {
      const result = readRetentionConfig({
        ATTACHMENT_TRASH_RETENTION_DAYS: '+1',
      });
      const config = expectOk(result);
      expect(config.trashRetentionMs).toBe(86_400_000);
    });

    it('accepts upper boundary: 365 days (when retentionDays >= 365)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '365',
        ATTACHMENT_TRASH_RETENTION_DAYS: '365',
      });
      const config = expectOk(result);
      expect(config.trashRetentionMs).toBe(365 * 86_400_000);
      expect(config.retentionMs).toBe(365 * 86_400_000);
    });

    it('accepts upper boundary with leading plus: +365 days', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '+365',
        ATTACHMENT_TRASH_RETENTION_DAYS: '+365',
      });
      const config = expectOk(result);
      expect(config.trashRetentionMs).toBe(365 * 86_400_000);
    });

    it('rejects below lower boundary: 0 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_TRASH_RETENTION_DAYS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative value: -1 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_TRASH_RETENTION_DAYS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 366 days with invalid_value even if total retention is larger', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '1000',
        ATTACHMENT_TRASH_RETENTION_DAYS: '366',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large out-of-bounds value: 5000 days with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_TRASH_RETENTION_DAYS: '5000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('6. Boundaries for ATTACHMENT_ORPHAN_GRACE_HOURS: [1 .. 720]', () => {
    it('accepts lower boundary: 1 hour (3 600 000 ms)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '1',
      });
      const config = expectOk(result);
      expect(config.orphanGraceMs).toBe(3_600_000);
    });

    it('accepts lower boundary with leading plus: +1 hour', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '+1',
      });
      const config = expectOk(result);
      expect(config.orphanGraceMs).toBe(3_600_000);
    });

    it('accepts upper boundary: 720 hours (30 days = 2 592 000 000 ms)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '720',
      });
      const config = expectOk(result);
      expect(config.orphanGraceMs).toBe(720 * 3_600_000);
      expect(config.orphanGraceMs).toBe(2_592_000_000);
    });

    it('accepts upper boundary with leading plus: +720 hours', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '+720',
      });
      const config = expectOk(result);
      expect(config.orphanGraceMs).toBe(720 * 3_600_000);
    });

    it('rejects below lower boundary: 0 hours with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative value: -1 hours with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 721 hours with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '721',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large out-of-bounds value: 9999 hours with invalid_value', () => {
      const result = readRetentionConfig({
        ATTACHMENT_ORPHAN_GRACE_HOURS: '9999',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('7. Cross-field validation: trashRetentionDays <= retentionDays', () => {
    it('accepts when trashRetentionDays is exactly equal to retentionDays at lower bound: 1 == 1', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '1',
        ATTACHMENT_TRASH_RETENTION_DAYS: '1',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(86_400_000);
      expect(config.trashRetentionMs).toBe(86_400_000);
    });

    it('accepts when trashRetentionDays is exactly equal to retentionDays at 30 == 30', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '30',
        ATTACHMENT_TRASH_RETENTION_DAYS: '30',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(30 * 86_400_000);
      expect(config.trashRetentionMs).toBe(30 * 86_400_000);
    });

    it('accepts when trashRetentionDays is exactly equal to retentionDays at upper trash bound: 365 == 365', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '365',
        ATTACHMENT_TRASH_RETENTION_DAYS: '365',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(365 * 86_400_000);
      expect(config.trashRetentionMs).toBe(365 * 86_400_000);
    });

    it('accepts when trashRetentionDays is strictly less than retentionDays: 10 < 30', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '30',
        ATTACHMENT_TRASH_RETENTION_DAYS: '10',
      });
      const config = expectOk(result);
      expect(config.retentionMs).toBe(30 * 86_400_000);
      expect(config.trashRetentionMs).toBe(10 * 86_400_000);
    });

    it('rejects when trashRetentionDays (2) exceeds retentionDays (1) by 1 day', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '1',
        ATTACHMENT_TRASH_RETENTION_DAYS: '2',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when trashRetentionDays (31) exceeds retentionDays (30)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '30',
        ATTACHMENT_TRASH_RETENTION_DAYS: '31',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when retentionDays is smaller than default trashRetentionDays (30)', () => {
      // retentionDays is 15 (within [1..3650]), trash is default (30) -> 30 > 15
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '15',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when trash (100) exceeds retention (50) even if both are within their individual bounds', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '50',
        ATTACHMENT_TRASH_RETENTION_DAYS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('8. Strict integer parsing and invalid formats', () => {
    const invalidFormatSamples = [
      '10.0',
      '10.5',
      '1.0',
      '365.0',
      '30.0',
      '24.0',
      '1e2',
      '1E2',
      '3.6e2',
      '0x10',
      '0X10',
      '0o20',
      '0b101',
      '30d',
      '30days',
      '24h',
      'd30',
      'h24',
      '-30',
      '-1',
      '-0',
      '+-30',
      '-+30',
      '++30',
      '--30',
      '+',
      '-',
      '3 0',
      '+ 30',
      ' 30 30 ',
      'NaN',
      'Infinity',
      '-Infinity',
      'null',
      'undefined',
      'true',
      'false',
    ];

    describe('Strict parsing for ATTACHMENT_RETENTION_DAYS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_RETENTION_DAYS: sample,
            ATTACHMENT_TRASH_RETENTION_DAYS: '1', // ensure trash <= retention doesn't obscure
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for ATTACHMENT_TRASH_RETENTION_DAYS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_TRASH_RETENTION_DAYS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for ATTACHMENT_ORPHAN_GRACE_HOURS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_ORPHAN_GRACE_HOURS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Non-string types rejection', () => {
      const nonStringValues = [
        123,
        0,
        true,
        false,
        {},
        [],
        [30],
        () => 30,
        Symbol('bad'),
      ];

      for (const val of nonStringValues) {
        it(`rejects non-string value of type ${typeof val} for ATTACHMENT_RETENTION_DAYS`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_RETENTION_DAYS: val,
            ATTACHMENT_TRASH_RETENTION_DAYS: '1',
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
          expect(details.reason).toBe('invalid_value');
        });

        it(`rejects non-string value of type ${typeof val} for ATTACHMENT_TRASH_RETENTION_DAYS`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_TRASH_RETENTION_DAYS: val,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
          expect(details.reason).toBe('invalid_value');
        });

        it(`rejects non-string value of type ${typeof val} for ATTACHMENT_ORPHAN_GRACE_HOURS`, () => {
          const result = readRetentionConfig({
            ATTACHMENT_ORPHAN_GRACE_HOURS: val,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });
  });

  describe('9. Order of validation failures', () => {
    it('fails on ATTACHMENT_RETENTION_DAYS when all variables have invalid formats', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: 'bad_retention',
        ATTACHMENT_TRASH_RETENTION_DAYS: 'bad_trash',
        ATTACHMENT_ORPHAN_GRACE_HOURS: 'bad_grace',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on ATTACHMENT_RETENTION_DAYS when all variables are out of bounds', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '0',
        ATTACHMENT_TRASH_RETENTION_DAYS: '0',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on ATTACHMENT_TRASH_RETENTION_DAYS when retention is valid but trash and grace are invalid', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '365',
        ATTACHMENT_TRASH_RETENTION_DAYS: 'bad_trash',
        ATTACHMENT_ORPHAN_GRACE_HOURS: 'bad_grace',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on ATTACHMENT_TRASH_RETENTION_DAYS when retention is valid but trash and grace are out of bounds', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '365',
        ATTACHMENT_TRASH_RETENTION_DAYS: '500',
        ATTACHMENT_ORPHAN_GRACE_HOURS: '1000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on ATTACHMENT_ORPHAN_GRACE_HOURS when retention and trash are valid but grace is invalid', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '365',
        ATTACHMENT_TRASH_RETENTION_DAYS: '30',
        ATTACHMENT_ORPHAN_GRACE_HOURS: 'bad_grace',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_ORPHAN_GRACE_HOURS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual bound before cross-field check for trash', () => {
      // trash is 500 (out of [1..365] bound), retention is 200 (trash > retention)
      // individual bound fails first on ATTACHMENT_TRASH_RETENTION_DAYS with invalid_value
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: '200',
        ATTACHMENT_TRASH_RETENTION_DAYS: '500',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('ATTACHMENT_TRASH_RETENTION_DAYS');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readRetentionConfig({
        ATTACHMENT_RETENTION_DAYS: 'invalid',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('10. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origRetention = process.env.ATTACHMENT_RETENTION_DAYS;
      const origTrash = process.env.ATTACHMENT_TRASH_RETENTION_DAYS;
      const origGrace = process.env.ATTACHMENT_ORPHAN_GRACE_HOURS;

      try {
        process.env.ATTACHMENT_RETENTION_DAYS = '999999';
        process.env.ATTACHMENT_TRASH_RETENTION_DAYS = '999999';
        process.env.ATTACHMENT_ORPHAN_GRACE_HOURS = '999999';

        // An empty passed env must ignore process.env completely and return defaults
        const emptyResult = readRetentionConfig({});
        const config = expectOk(emptyResult);
        expect(config.retentionMs).toBe(CORE_ATTACHMENT_RETENTION_MS);
        expect(config.trashRetentionMs).toBe(CORE_ATTACHMENT_TRASH_RETENTION_MS);
        expect(config.orphanGraceMs).toBe(CORE_ATTACHMENT_ORPHAN_GRACE_MS);

        // Explicit parameters must override without interference from process.env
        const customResult = readRetentionConfig({
          ATTACHMENT_RETENTION_DAYS: '100',
          ATTACHMENT_TRASH_RETENTION_DAYS: '20',
          ATTACHMENT_ORPHAN_GRACE_HOURS: '12',
        });
        const customConfig = expectOk(customResult);
        expect(customConfig.retentionMs).toBe(100 * 86_400_000);
        expect(customConfig.trashRetentionMs).toBe(20 * 86_400_000);
        expect(customConfig.orphanGraceMs).toBe(12 * 3_600_000);
      } finally {
        if (origRetention === undefined) delete process.env.ATTACHMENT_RETENTION_DAYS;
        else process.env.ATTACHMENT_RETENTION_DAYS = origRetention;

        if (origTrash === undefined) delete process.env.ATTACHMENT_TRASH_RETENTION_DAYS;
        else process.env.ATTACHMENT_TRASH_RETENTION_DAYS = origTrash;

        if (origGrace === undefined) delete process.env.ATTACHMENT_ORPHAN_GRACE_HOURS;
        else process.env.ATTACHMENT_ORPHAN_GRACE_HOURS = origGrace;
      }
    });
  });
});
