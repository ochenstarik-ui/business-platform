import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  NOTIFICATION_ENV,
  readNotificationConfig,
  type NotificationMode,
  DEFAULT_NOTIFICATION_MODE,
  DEFAULT_NOTIFICATION_DIGEST_AT,
  DEFAULT_NOTIFICATION_QUIET_FROM,
  DEFAULT_NOTIFICATION_QUIET_TO,
  DEFAULT_NOTIFICATION_MAX_PER_HOUR,
  DEFAULT_NOTIFICATION_MUTED_EVENTS,
  NOTIFICATION_MODES,
  NOTIFICATION_MAX_PER_HOUR_MIN,
  NOTIFICATION_MAX_PER_HOUR_MAX,
  DEFAULT_NOTIFICATION_CONFIG,
} from '../src/index.js';

describe('FND-CFG-23 — notification configuration parsing and validation', () => {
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

  const DEFAULT_MODE: NotificationMode = 'instant';
  const DEFAULT_DIGEST_AT = '09:00';
  const DEFAULT_QUIET_FROM = '';
  const DEFAULT_QUIET_TO = '';
  const DEFAULT_MAX_PER_HOUR = 20;
  const DEFAULT_MUTED_EVENTS: readonly string[] = [];

  describe('1. Constants and exports', () => {
    it('exports NOTIFICATION_ENV with exact environment variable mapping', () => {
      expect(NOTIFICATION_ENV).toEqual({
        mode: 'NOTIFICATION_MODE',
        digestAt: 'NOTIFICATION_DIGEST_AT',
        quietFrom: 'NOTIFICATION_QUIET_FROM',
        quietTo: 'NOTIFICATION_QUIET_TO',
        maxPerHour: 'NOTIFICATION_MAX_PER_HOUR',
        mutedEvents: 'NOTIFICATION_MUTED_EVENTS',
      });
    });

    it('freezes NOTIFICATION_ENV', () => {
      expect(Object.isFrozen(NOTIFICATION_ENV)).toBe(true);
    });

    it('exports readNotificationConfig as a function', () => {
      expect(typeof readNotificationConfig).toBe('function');
    });

    it('exports default constant values matching specification', () => {
      expect(DEFAULT_NOTIFICATION_MODE).toBe('instant');
      expect(DEFAULT_NOTIFICATION_DIGEST_AT).toBe('09:00');
      expect(DEFAULT_NOTIFICATION_QUIET_FROM).toBe('');
      expect(DEFAULT_NOTIFICATION_QUIET_TO).toBe('');
      expect(DEFAULT_NOTIFICATION_MAX_PER_HOUR).toBe(20);
      expect(DEFAULT_NOTIFICATION_MUTED_EVENTS).toEqual([]);
    });

    it('freezes DEFAULT_NOTIFICATION_MUTED_EVENTS', () => {
      expect(Object.isFrozen(DEFAULT_NOTIFICATION_MUTED_EVENTS)).toBe(true);
    });

    it('exports allowed notification modes matching specification', () => {
      expect(NOTIFICATION_MODES).toEqual(['instant', 'digest', 'off']);
      expect(Object.isFrozen(NOTIFICATION_MODES)).toBe(true);
    });

    it('exports boundary constants matching specification', () => {
      expect(NOTIFICATION_MAX_PER_HOUR_MIN).toBe(1);
      expect(NOTIFICATION_MAX_PER_HOUR_MAX).toBe(1000);
    });

    it('exports DEFAULT_NOTIFICATION_CONFIG as a frozen object', () => {
      expect(DEFAULT_NOTIFICATION_CONFIG).toEqual({
        mode: 'instant',
        digestAt: '09:00',
        quietFrom: '',
        quietTo: '',
        maxPerHour: 20,
        mutedEvents: [],
      });
      expect(Object.isFrozen(DEFAULT_NOTIFICATION_CONFIG)).toBe(true);
      expect(Object.isFrozen(DEFAULT_NOTIFICATION_CONFIG.mutedEvents)).toBe(true);
    });
  });

  describe('2. Default configuration when variables are absent, empty, or whitespace', () => {
    it('returns default configuration when env is omitted', () => {
      const config = expectOk(readNotificationConfig());
      expect(config).toEqual({
        mode: DEFAULT_MODE,
        digestAt: DEFAULT_DIGEST_AT,
        quietFrom: DEFAULT_QUIET_FROM,
        quietTo: DEFAULT_QUIET_TO,
        maxPerHour: DEFAULT_MAX_PER_HOUR,
        mutedEvents: DEFAULT_MUTED_EVENTS,
      });
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    it('returns default configuration when env is empty object', () => {
      const config = expectOk(readNotificationConfig({}));
      expect(config).toEqual(DEFAULT_NOTIFICATION_CONFIG);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    it('returns default values when all variables are empty strings', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: '',
          NOTIFICATION_DIGEST_AT: '',
          NOTIFICATION_QUIET_FROM: '',
          NOTIFICATION_QUIET_TO: '',
          NOTIFICATION_MAX_PER_HOUR: '',
          NOTIFICATION_MUTED_EVENTS: '',
        }),
      );
      expect(config).toEqual(DEFAULT_NOTIFICATION_CONFIG);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    it('returns default values when all variables are whitespace-only strings', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: '   ',
          NOTIFICATION_DIGEST_AT: '\t',
          NOTIFICATION_QUIET_FROM: '  \n',
          NOTIFICATION_QUIET_TO: '\t\t',
          NOTIFICATION_MAX_PER_HOUR: '  ',
          NOTIFICATION_MUTED_EVENTS: ' \t ',
        }),
      );
      expect(config).toEqual(DEFAULT_NOTIFICATION_CONFIG);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    describe('Null value handling for each variable', () => {
      it('uses default mode when NOTIFICATION_MODE is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_MODE: null as unknown as string }),
        );
        expect(config.mode).toBe(DEFAULT_MODE);
      });

      it('uses default digestAt when NOTIFICATION_DIGEST_AT is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_DIGEST_AT: null as unknown as string }),
        );
        expect(config.digestAt).toBe(DEFAULT_DIGEST_AT);
      });

      it('uses default quietFrom when NOTIFICATION_QUIET_FROM is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_QUIET_FROM: null as unknown as string }),
        );
        expect(config.quietFrom).toBe(DEFAULT_QUIET_FROM);
      });

      it('uses default quietTo when NOTIFICATION_QUIET_TO is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_QUIET_TO: null as unknown as string }),
        );
        expect(config.quietTo).toBe(DEFAULT_QUIET_TO);
      });

      it('uses default maxPerHour when NOTIFICATION_MAX_PER_HOUR is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: null as unknown as string }),
        );
        expect(config.maxPerHour).toBe(DEFAULT_MAX_PER_HOUR);
      });

      it('uses default mutedEvents when NOTIFICATION_MUTED_EVENTS is null', () => {
        const config = expectOk(
          readNotificationConfig({ NOTIFICATION_MUTED_EVENTS: null as unknown as string }),
        );
        expect(config.mutedEvents).toEqual(DEFAULT_MUTED_EVENTS);
      });

      it('uses all defaults when every variable is explicitly null', () => {
        const config = expectOk(
          readNotificationConfig({
            NOTIFICATION_MODE: null as unknown as string,
            NOTIFICATION_DIGEST_AT: null as unknown as string,
            NOTIFICATION_QUIET_FROM: null as unknown as string,
            NOTIFICATION_QUIET_TO: null as unknown as string,
            NOTIFICATION_MAX_PER_HOUR: null as unknown as string,
            NOTIFICATION_MUTED_EVENTS: null as unknown as string,
          }),
        );
        expect(config).toEqual(DEFAULT_NOTIFICATION_CONFIG);
        expect(Object.isFrozen(config)).toBe(true);
        expect(Object.isFrozen(config.mutedEvents)).toBe(true);
      });
    });
  });

  describe('3. Mode parsing (NOTIFICATION_MODE)', () => {
    it('accepts lowercase "instant"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'instant' }));
      expect(config.mode).toBe('instant');
    });

    it('accepts uppercase "INSTANT" and normalizes to "instant"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'INSTANT' }));
      expect(config.mode).toBe('instant');
    });

    it('accepts mixed case "Instant" and normalizes to "instant"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'Instant' }));
      expect(config.mode).toBe('instant');
    });

    it('accepts lowercase "digest"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'digest' }));
      expect(config.mode).toBe('digest');
    });

    it('accepts uppercase "DIGEST" and normalizes to "digest"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'DIGEST' }));
      expect(config.mode).toBe('digest');
    });

    it('accepts lowercase "off"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'off' }));
      expect(config.mode).toBe('off');
    });

    it('accepts uppercase "OFF" and normalizes to "off"', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'OFF' }));
      expect(config.mode).toBe('off');
    });

    it('accepts mode with surrounding whitespace and trims it', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: '  digest  ' }));
      expect(config.mode).toBe('digest');
    });

    it('rejects invalid mode values with invalid_value', () => {
      const invalidModes = [
        'none',
        'disabled',
        'email',
        'all',
        'webhook',
        'push',
        'never',
        'always',
        'true',
        'false',
        '0',
        '1',
        'undefined',
        'null',
      ];

      for (const mode of invalidModes) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_MODE: mode }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mode);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('4. Digest time parsing (NOTIFICATION_DIGEST_AT)', () => {
    it('accepts valid HH:MM times with leading zeros', () => {
      const validTimes = ['00:00', '09:00', '12:30', '18:45', '23:59', '05:05'];
      for (const time of validTimes) {
        const config = expectOk(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        expect(config.digestAt).toBe(time);
      }
    });

    it('trims surrounding whitespace from valid digestAt', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_DIGEST_AT: '  10:15  ' }));
      expect(config.digestAt).toBe('10:15');
    });

    it('rejects hours missing leading zero with invalid_value', () => {
      const badHours = ['0:00', '9:00', '9:30', '1:59'];
      for (const time of badHours) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects minutes missing leading zero with invalid_value', () => {
      const badMinutes = ['09:0', '12:5', '00:0'];
      for (const time of badMinutes) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects hours outside 00-23 range with invalid_value', () => {
      const outOfRangeHours = ['24:00', '25:00', '99:00', '24:01', '30:00'];
      for (const time of outOfRangeHours) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects minutes outside 00-59 range with invalid_value', () => {
      const outOfRangeMinutes = ['12:60', '00:60', '09:99', '23:61'];
      for (const time of outOfRangeMinutes) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects strings not exactly 5 characters in length', () => {
      const wrongLengths = ['009:00', '09:000', '09:00:00', '9:0', '0900'];
      for (const time of wrongLengths) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects incorrect separators with invalid_value', () => {
      const wrongSeparators = ['09-00', '09.00', '09 00', '09/00', '09;00', '09_00'];
      for (const time of wrongSeparators) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-numeric characters with invalid_value', () => {
      const nonNumeric = ['aa:bb', '1a:00', '09:2a', '12:xx', 'noon!', 'night'];
      for (const time of nonNumeric) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: time }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('5. Quiet hours parsing (NOTIFICATION_QUIET_FROM & NOTIFICATION_QUIET_TO)', () => {
    it('accepts both quietFrom and quietTo when both are valid and distinct', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(config.quietFrom).toBe('22:00');
      expect(config.quietTo).toBe('07:00');
    });

    it('accepts same-day quiet hours range', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '01:00',
          NOTIFICATION_QUIET_TO: '06:00',
        }),
      );
      expect(config.quietFrom).toBe('01:00');
      expect(config.quietTo).toBe('06:00');
    });

    it('trims whitespace around valid quiet hours values', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '  23:00  ',
          NOTIFICATION_QUIET_TO: '  08:00  ',
        }),
      );
      expect(config.quietFrom).toBe('23:00');
      expect(config.quietTo).toBe('08:00');
    });

    it('allows both quiet hours to be empty (unset)', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '',
          NOTIFICATION_QUIET_TO: '',
        }),
      );
      expect(config.quietFrom).toBe('');
      expect(config.quietTo).toBe('');
    });

    it('allows both quiet hours to be whitespace (unset)', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '   ',
          NOTIFICATION_QUIET_TO: '\t',
        }),
      );
      expect(config.quietFrom).toBe('');
      expect(config.quietTo).toBe('');
    });

    it('rejects invalid format for NOTIFICATION_QUIET_FROM with invalid_value', () => {
      const badTimes = ['9:00', '24:00', '12:60', 'abc', '22:00:00', '22-00', '09:0'];
      for (const time of badTimes) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: time,
            NOTIFICATION_QUIET_TO: '07:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects invalid format for NOTIFICATION_QUIET_TO with invalid_value', () => {
      const badTimes = ['7:00', '24:00', '07:60', 'xyz', '07:00:00', '07-00', '07:0'];
      for (const time of badTimes) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
            NOTIFICATION_QUIET_TO: time,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('6. Max per hour parsing and boundaries [1..1000] (NOTIFICATION_MAX_PER_HOUR)', () => {
    it('accepts exact lower boundary: 1', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1' }));
      expect(config.maxPerHour).toBe(1);
    });

    it('accepts lower boundary + 1: 2', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '2' }));
      expect(config.maxPerHour).toBe(2);
    });

    it('accepts default value: 20', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '20' }));
      expect(config.maxPerHour).toBe(20);
    });

    it('accepts arbitrary valid value: 50', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '50' }));
      expect(config.maxPerHour).toBe(50);
    });

    it('accepts upper boundary - 1: 999', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '999' }));
      expect(config.maxPerHour).toBe(999);
    });

    it('accepts exact upper boundary: 1000', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1000' }));
      expect(config.maxPerHour).toBe(1000);
    });

    it('trims whitespace around maxPerHour', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '  100  ' }));
      expect(config.maxPerHour).toBe(100);
    });

    it('rejects below lower boundary (0) with invalid_value', () => {
      const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '0' }));
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative numbers with invalid_value', () => {
      const negatives = ['-1', '-20', '-1000'];
      for (const val of negatives) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: val }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects above upper boundary (1001) with invalid_value', () => {
      const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1001' }));
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects significantly above upper boundary with invalid_value', () => {
      const outOfBounds = ['1002', '5000', '100000'];
      for (const val of outOfBounds) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: val }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects floating point numbers with invalid_value', () => {
      const floats = ['20.5', '1.0', '1.5', '20,5', '99.99'];
      for (const val of floats) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: val }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-numeric string values with invalid_value', () => {
      const nonNumerics = ['abc', 'twenty', '10x', '1e2', '0x10', 'Infinity', '-Infinity', 'NaN'];
      for (const val of nonNumerics) {
        const err = expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: val }));
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('7. Muted events parsing (NOTIFICATION_MUTED_EVENTS)', () => {
    it('parses comma-separated list of event names', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'user.login, billing.paid, order.created',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login', 'billing.paid', 'order.created']);
    });

    it('trims whitespace around event names and discards empty chunks', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: '  user.login , , billing.paid ,  , order.created  ',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login', 'billing.paid', 'order.created']);
    });

    it('normalizes event names to lowercase', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'USER.LOGIN, Billing.Paid, ORDER.CREATED',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login', 'billing.paid', 'order.created']);
    });

    it('deduplicates items while preserving order of first appearance', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'user.login, order.created, user.login, billing.paid, order.created',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login', 'order.created', 'billing.paid']);
    });

    it('deduplicates across different cases preserving first occurrence', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'USER.LOGIN, user.login, User.Login',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login']);
    });

    it('freezes the returned mutedEvents array', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'user.login, order.created',
        }),
      );
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    it('accepts valid event names at boundary lengths: 3 characters', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'abc, 123, a.b, a_b, ._.',
        }),
      );
      expect(config.mutedEvents).toEqual(['abc', '123', 'a.b', 'a_b', '._.']);
    });

    it('accepts valid event names at boundary lengths: 64 characters', () => {
      const longName = 'a'.repeat(64);
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: longName,
        }),
      );
      expect(config.mutedEvents).toEqual([longName]);
    });

    it('accepts event names with lowercase letters, numbers, dots, and underscores', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'app_v2.user_123.auth.success_event',
        }),
      );
      expect(config.mutedEvents).toEqual(['app_v2.user_123.auth.success_event']);
    });

    it('rejects event name shorter than 3 characters with invalid_value', () => {
      const shortNames = ['a', 'ab', '..', '__', '12', 'a_'];
      for (const name of shortNames) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_MUTED_EVENTS: name,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects event name longer than 64 characters with invalid_value', () => {
      const tooLongName = 'a'.repeat(65);
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: tooLongName,
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects event names containing hyphens with invalid_value', () => {
      const hyphenNames = ['user-login', 'order-created-event', 'a-b'];
      for (const name of hyphenNames) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_MUTED_EVENTS: name,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects event names containing spaces with invalid_value', () => {
      const spaceNames = ['user login', 'event with space'];
      for (const name of spaceNames) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_MUTED_EVENTS: name,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects event names containing special symbols with invalid_value', () => {
      const specialCharNames = [
        'event@name',
        'event/path',
        'event:type',
        'event#1',
        'event!bang',
        'event$dollar',
        'event%percent',
      ];
      for (const name of specialCharNames) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_MUTED_EVENTS: name,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-latin characters (cyrillic) with invalid_value', () => {
      const cyrillicNames = ['событие', 'логин.пользователя', 'заказ_создан'];
      for (const name of cyrillicNames) {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_MUTED_EVENTS: name,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects whole list if any single item is invalid', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'valid.event, invalid-event, another.valid',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.mutedEvents);
      expect(details.reason).toBe('invalid_value');
    });

    it('returns empty array when event list is only commas and spaces', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: ' , ,  , ',
        }),
      );
      expect(config.mutedEvents).toEqual([]);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });
  });

  describe('8. Cross-field validation rules', () => {
    describe('Cross-rule 1: Quiet hours must be specified as a pair', () => {
      it('rejects when quietFrom is set but quietTo is absent with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietFrom is set but quietTo is empty string with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
            NOTIFICATION_QUIET_TO: '',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietFrom is set but quietTo is whitespace with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
            NOTIFICATION_QUIET_TO: '   ',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietFrom is set but quietTo is null with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
            NOTIFICATION_QUIET_TO: null as unknown as string,
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietTo is set but quietFrom is absent with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_TO: '07:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietTo is set but quietFrom is empty string with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '',
            NOTIFICATION_QUIET_TO: '07:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietTo is set but quietFrom is whitespace with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '  \t ',
            NOTIFICATION_QUIET_TO: '07:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
        expect(details.reason).toBe('required');
      });

      it('rejects when quietTo is set but quietFrom is null with reason "required"', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: null as unknown as string,
            NOTIFICATION_QUIET_TO: '07:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
        expect(details.reason).toBe('required');
      });
    });

    describe('Cross-rule 2: Matching boundaries of quiet hours are forbidden', () => {
      it('rejects identical quietFrom and quietTo (22:00 / 22:00) with invalid_value on quietTo', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '22:00',
            NOTIFICATION_QUIET_TO: '22:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects identical quietFrom and quietTo at midnight (00:00 / 00:00) with invalid_value on quietTo', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '00:00',
            NOTIFICATION_QUIET_TO: '00:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects identical quietFrom and quietTo at noon (12:00 / 12:00) with invalid_value on quietTo', () => {
        const err = expectError(
          readNotificationConfig({
            NOTIFICATION_QUIET_FROM: '12:00',
            NOTIFICATION_QUIET_TO: '12:00',
          }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('Cross-rule 3: In digest mode, digestAt cannot fall within quiet hours', () => {
      describe('Midnight-crossing quiet hours (e.g. 22:00 to 07:00)', () => {
        it('rejects digestAt inside quiet hours before midnight (23:30) with invalid_value on digestAt', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:30',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside quiet hours in late evening with non-zero minutes (22:30)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '22:30',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside quiet hours one minute before start (21:59)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '21:59',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.digestAt).toBe('21:59');
        });

        it('rejects digestAt inside quiet hours one minute after start (22:01)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '22:01',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside quiet hours one minute before end (06:59)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '06:59',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside quiet hours exactly at end boundary (07:00)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '07:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.digestAt).toBe('07:00');
        });

        it('accepts digestAt outside quiet hours one minute after end (07:01)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '07:01',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.digestAt).toBe('07:01');
        });

        it('rejects digestAt exactly at the start of quiet hours (22:00)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '22:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside quiet hours at midnight (00:00)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside quiet hours after midnight (02:00)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '02:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside quiet hours near end of quiet period (06:30)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '06:30',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside midnight-crossing quiet hours (09:00 default)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.mode).toBe('digest');
          expect(config.digestAt).toBe('09:00');
        });

        it('accepts digestAt outside midnight-crossing quiet hours during the day (12:00, 18:00, 21:30)', () => {
          const outsideTimes = ['12:00', '18:00', '21:30', '08:00'];
          for (const time of outsideTimes) {
            const config = expectOk(
              readNotificationConfig({
                NOTIFICATION_MODE: 'digest',
                NOTIFICATION_DIGEST_AT: time,
                NOTIFICATION_QUIET_FROM: '22:00',
                NOTIFICATION_QUIET_TO: '07:00',
              }),
            );
            expect(config.digestAt).toBe(time);
          }
        });
      });

      describe('Same-day quiet hours (e.g. 01:00 to 06:00)', () => {
        it('rejects digestAt inside same-day quiet hours at start (01:00)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '01:00',
              NOTIFICATION_QUIET_FROM: '01:00',
              NOTIFICATION_QUIET_TO: '06:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt inside same-day quiet hours in middle (03:30)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '03:30',
              NOTIFICATION_QUIET_FROM: '01:00',
              NOTIFICATION_QUIET_TO: '06:00',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside same-day quiet hours before quiet start (00:30)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:30',
              NOTIFICATION_QUIET_FROM: '01:00',
              NOTIFICATION_QUIET_TO: '06:00',
            }),
          );
          expect(config.digestAt).toBe('00:30');
        });

        it('accepts digestAt outside same-day quiet hours after quiet end (09:00, 15:00, 23:00)', () => {
          const outsideTimes = ['09:00', '15:00', '23:00'];
          for (const time of outsideTimes) {
            const config = expectOk(
              readNotificationConfig({
                NOTIFICATION_MODE: 'digest',
                NOTIFICATION_DIGEST_AT: time,
                NOTIFICATION_QUIET_FROM: '01:00',
                NOTIFICATION_QUIET_TO: '06:00',
              }),
            );
            expect(config.digestAt).toBe(time);
          }
        });
      });

      describe('Same-day quiet hours with minute precision (e.g. 09:15 to 09:45)', () => {
        it('rejects digestAt inside quiet hours in the middle (09:30) with invalid_value on digestAt', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:30',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside quiet hours before quiet start in same hour (09:10)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:10',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          expect(config.digestAt).toBe('09:10');
        });

        it('accepts digestAt outside quiet hours after quiet end in same hour (09:50)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:50',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          expect(config.digestAt).toBe('09:50');
        });

        it('rejects digestAt exactly at start of quiet hours with non-zero minutes (09:15)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:15',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt exactly at end of quiet hours with non-zero minutes (09:45)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:45',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          expect(config.digestAt).toBe('09:45');
        });

        it('accepts digestAt one minute before quiet start (09:14)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:14',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          expect(config.digestAt).toBe('09:14');
        });

        it('rejects digestAt one minute before quiet end (09:44)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '09:44',
              NOTIFICATION_QUIET_FROM: '09:15',
              NOTIFICATION_QUIET_TO: '09:45',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });
      });

      describe('Midnight-crossing quiet hours with minute precision (e.g. 23:30 to 00:30)', () => {
        it('rejects digestAt inside quiet hours before midnight (23:45) with invalid_value on digestAt', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:45',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside quiet hours before midnight in same hour (23:15)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:15',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          expect(config.digestAt).toBe('23:15');
        });

        it('rejects digestAt inside quiet hours after midnight (00:15) with invalid_value on digestAt', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:15',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt outside quiet hours after midnight in same hour (00:45)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:45',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          expect(config.digestAt).toBe('00:45');
        });

        it('rejects digestAt exactly at start of midnight-crossing quiet hours (23:30)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:30',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('accepts digestAt one minute before start of midnight-crossing quiet hours (23:29)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:29',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          expect(config.digestAt).toBe('23:29');
        });

        it('accepts digestAt exactly at end of midnight-crossing quiet hours (00:30)', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:30',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          expect(config.digestAt).toBe('00:30');
        });

        it('rejects digestAt one minute before end of midnight-crossing quiet hours (00:29)', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:29',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt at midnight (00:00) during midnight-crossing quiet hours', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '00:00',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects digestAt at 23:59 during midnight-crossing quiet hours', () => {
          const err = expectError(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:59',
              NOTIFICATION_QUIET_FROM: '23:30',
              NOTIFICATION_QUIET_TO: '00:30',
            }),
          );
          const details = getDetails(err);
          expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
          expect(details.reason).toBe('invalid_value');
        });
      });

      describe('Rule 3 does NOT apply when mode is not digest', () => {
        it('allows digestAt to fall in quiet hours when mode is "instant"', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'instant',
              NOTIFICATION_DIGEST_AT: '23:30',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.mode).toBe('instant');
          expect(config.digestAt).toBe('23:30');
        });

        it('allows digestAt to fall in quiet hours when mode is "off"', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'off',
              NOTIFICATION_DIGEST_AT: '02:00',
              NOTIFICATION_QUIET_FROM: '22:00',
              NOTIFICATION_QUIET_TO: '07:00',
            }),
          );
          expect(config.mode).toBe('off');
          expect(config.digestAt).toBe('02:00');
        });

        it('allows any valid digestAt when quiet hours are not set', () => {
          const config = expectOk(
            readNotificationConfig({
              NOTIFICATION_MODE: 'digest',
              NOTIFICATION_DIGEST_AT: '23:30',
              NOTIFICATION_QUIET_FROM: '',
              NOTIFICATION_QUIET_TO: '',
            }),
          );
          expect(config.mode).toBe('digest');
          expect(config.digestAt).toBe('23:30');
        });
      });
    });
  });

  describe('9. Order of validation failures', () => {
    it('fails on mode before digestAt', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'invalid_mode',
          NOTIFICATION_DIGEST_AT: 'invalid_time',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.mode);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on digestAt before quietFrom', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_DIGEST_AT: 'invalid_time',
          NOTIFICATION_QUIET_FROM: 'invalid_time',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.digestAt);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on quietFrom before quietTo', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: 'invalid_time',
          NOTIFICATION_QUIET_TO: 'invalid_time',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on quietTo before maxPerHour', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: 'invalid_time',
          NOTIFICATION_MAX_PER_HOUR: '-5',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on maxPerHour before mutedEvents', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MAX_PER_HOUR: '-5',
          NOTIFICATION_MUTED_EVENTS: 'invalid-event-name!',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.maxPerHour);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual field format before cross-validation rule 1', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: 'bad_format',
          NOTIFICATION_QUIET_TO: '',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual field format before cross-validation rule 2', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: 'bad_time',
          NOTIFICATION_QUIET_TO: 'bad_time',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietFrom);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on cross-rule 1 before cross-rule 2', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
      expect(details.reason).toBe('required');
    });

    it('fails on cross-rule 2 before cross-rule 3', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '22:00',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '22:00',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(NOTIFICATION_ENV.quietTo);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('10. Acceptance criteria mutation verification', () => {
    it('verifies all 6 default values are exact and detects mutation', () => {
      const config = expectOk(readNotificationConfig({}));
      expect(config.mode).toBe('instant');
      expect(config.digestAt).toBe('09:00');
      expect(config.quietFrom).toBe('');
      expect(config.quietTo).toBe('');
      expect(config.maxPerHour).toBe(20);
      expect(config.mutedEvents).toEqual([]);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });

    it('detects if time format stops requiring leading zeros for hours or minutes', () => {
      const badTime1 = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: '9:00' }));
      expect(getDetails(badTime1).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(badTime1).reason).toBe('invalid_value');

      const badTime2 = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: '09:0' }));
      expect(getDetails(badTime2).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(badTime2).reason).toBe('invalid_value');
    });

    it('detects if time format allows hours greater than 23', () => {
      const badHours = expectError(readNotificationConfig({ NOTIFICATION_DIGEST_AT: '24:00' }));
      expect(getDetails(badHours).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(badHours).reason).toBe('invalid_value');
    });

    it('detects removal of cross-rule 1: quiet hours must be a pair', () => {
      const err1 = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '',
        }),
      );
      expect(getDetails(err1).field).toBe('NOTIFICATION_QUIET_TO');
      expect(getDetails(err1).reason).toBe('required');

      const err2 = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(getDetails(err2).field).toBe('NOTIFICATION_QUIET_FROM');
      expect(getDetails(err2).reason).toBe('required');
    });

    it('detects removal of cross-rule 2: matching quiet hours boundaries forbidden', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '22:00',
        }),
      );
      expect(getDetails(err).field).toBe('NOTIFICATION_QUIET_TO');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('detects removal of cross-rule 3: digest time inside quiet hours forbidden', () => {
      const err = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '23:30',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(getDetails(err).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('detects if midnight-crossing quiet hours are not properly handled', () => {
      const insideBeforeMidnight = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '23:30',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(getDetails(insideBeforeMidnight).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideBeforeMidnight).reason).toBe('invalid_value');

      const insideAfterMidnight = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '02:00',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(getDetails(insideAfterMidnight).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideAfterMidnight).reason).toBe('invalid_value');

      const outsideDaytime = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '12:00',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(outsideDaytime.digestAt).toBe('12:00');
    });

    it('detects if minutes are discarded or shifted in quiet hours checks', () => {
      // 1. Same-day quiet hours within single hour (09:15 to 09:45)
      const insideSameHour = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '09:30',
          NOTIFICATION_QUIET_FROM: '09:15',
          NOTIFICATION_QUIET_TO: '09:45',
        }),
      );
      expect(getDetails(insideSameHour).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideSameHour).reason).toBe('invalid_value');

      const beforeSameHour = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '09:10',
          NOTIFICATION_QUIET_FROM: '09:15',
          NOTIFICATION_QUIET_TO: '09:45',
        }),
      );
      expect(beforeSameHour.digestAt).toBe('09:10');

      const afterSameHour = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '09:50',
          NOTIFICATION_QUIET_FROM: '09:15',
          NOTIFICATION_QUIET_TO: '09:45',
        }),
      );
      expect(afterSameHour.digestAt).toBe('09:50');

      // 2. 22:00 to 07:00: 22:30 inside vs 21:30 outside
      const insideLateEvening = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '22:30',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(getDetails(insideLateEvening).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideLateEvening).reason).toBe('invalid_value');

      const outsideBeforeStart = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '21:30',
          NOTIFICATION_QUIET_FROM: '22:00',
          NOTIFICATION_QUIET_TO: '07:00',
        }),
      );
      expect(outsideBeforeStart.digestAt).toBe('21:30');

      // 3. Midnight-crossing with minutes (23:30 to 00:30)
      const insideBeforeMidnight = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '23:45',
          NOTIFICATION_QUIET_FROM: '23:30',
          NOTIFICATION_QUIET_TO: '00:30',
        }),
      );
      expect(getDetails(insideBeforeMidnight).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideBeforeMidnight).reason).toBe('invalid_value');

      const outsideBeforeMidnight = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '23:15',
          NOTIFICATION_QUIET_FROM: '23:30',
          NOTIFICATION_QUIET_TO: '00:30',
        }),
      );
      expect(outsideBeforeMidnight.digestAt).toBe('23:15');

      const insideAfterMidnight = expectError(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '00:15',
          NOTIFICATION_QUIET_FROM: '23:30',
          NOTIFICATION_QUIET_TO: '00:30',
        }),
      );
      expect(getDetails(insideAfterMidnight).field).toBe('NOTIFICATION_DIGEST_AT');
      expect(getDetails(insideAfterMidnight).reason).toBe('invalid_value');

      const outsideAfterMidnight = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '00:45',
          NOTIFICATION_QUIET_FROM: '23:30',
          NOTIFICATION_QUIET_TO: '00:30',
        }),
      );
      expect(outsideAfterMidnight.digestAt).toBe('00:45');
    });

    it('detects if timeToMinutes calculation formula is mutated or shifted by an offset', () => {
      const srcPath = new URL('../src/notification-config.ts', import.meta.url);
      const src = readFileSync(srcPath, 'utf-8');
      const fnMatch = src.match(/function timeToMinutes\s*\([^)]*\)[^{]*\{[\s\S]*?return\s+([^;]+);/);
      expect(fnMatch).toBeTruthy();
      const returnExpr = fnMatch![1].replace(/\s+/g, ' ').trim();
      expect(returnExpr).toBe('hours * 60 + minutes');

      const fn = new Function('hours', 'minutes', `return ${returnExpr};`) as (h: number, m: number) => number;
      expect(fn(0, 0)).toBe(0);
      expect(fn(0, 1)).toBe(1);
      expect(fn(1, 0)).toBe(60);
      expect(fn(1, 30)).toBe(90);
      expect(fn(9, 15)).toBe(555);
      expect(fn(22, 30)).toBe(1350);
    });

    it('detects boundary shifts by +/- 1 on NOTIFICATION_MAX_PER_HOUR [1..1000]', () => {
      expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1' }));
      expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '0' }));
      expectOk(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1000' }));
      expectError(readNotificationConfig({ NOTIFICATION_MAX_PER_HOUR: '1001' }));
    });

    it('detects if muted events deduplication stops removing duplicates', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MUTED_EVENTS: 'user.login, order.created, user.login',
        }),
      );
      expect(config.mutedEvents).toEqual(['user.login', 'order.created']);
    });

    it('verifies mode in uppercase is handled correctly', () => {
      const config = expectOk(readNotificationConfig({ NOTIFICATION_MODE: 'DIGEST' }));
      expect(config.mode).toBe('digest');
    });

    it('verifies null value for every single variable produces default value', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: null as unknown as string,
          NOTIFICATION_DIGEST_AT: null as unknown as string,
          NOTIFICATION_QUIET_FROM: null as unknown as string,
          NOTIFICATION_QUIET_TO: null as unknown as string,
          NOTIFICATION_MAX_PER_HOUR: null as unknown as string,
          NOTIFICATION_MUTED_EVENTS: null as unknown as string,
        }),
      );
      expect(config).toEqual(DEFAULT_NOTIFICATION_CONFIG);
    });

    it('verifies full valid custom configuration object is parsed and frozen', () => {
      const config = expectOk(
        readNotificationConfig({
          NOTIFICATION_MODE: 'digest',
          NOTIFICATION_DIGEST_AT: '10:00',
          NOTIFICATION_QUIET_FROM: '21:00',
          NOTIFICATION_QUIET_TO: '08:00',
          NOTIFICATION_MAX_PER_HOUR: '50',
          NOTIFICATION_MUTED_EVENTS: 'user.created, order.paid',
        }),
      );
      expect(config).toEqual({
        mode: 'digest',
        digestAt: '10:00',
        quietFrom: '21:00',
        quietTo: '08:00',
        maxPerHour: 50,
        mutedEvents: ['user.created', 'order.paid'],
      });
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.mutedEvents)).toBe(true);
    });
  });
});
