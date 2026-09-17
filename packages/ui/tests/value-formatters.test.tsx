import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  formatValueDate,
  formatValueDateTime,
  formatRelativeTime,
  FormContext,
  useFormContext,
  createForm,
  type FormInstance,
} from '../src/index.js';

describe('FND-UI-2 Value formatters & FormContext coverage', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. formatValueDate
  // =========================================================================
  describe('formatValueDate', () => {
    const isoLateNight = '2026-09-05T23:30:00.000Z';

    it('includes explicit timeZone in format options', () => {
      // 23:30 UTC on 2026-09-05 is 08:30 on 2026-09-06 in Tokyo (UTC+9)
      const tokyoDate = formatValueDate(isoLateNight, 'Asia/Tokyo', undefined, 'ru');
      // 23:30 UTC on 2026-09-05 is 19:30 on 2026-09-05 in New York (UTC-4)
      const nyDate = formatValueDate(isoLateNight, 'America/New_York', undefined, 'ru');

      expect(tokyoDate).toContain('6');
      expect(tokyoDate).toContain('сентября');
      expect(nyDate).toContain('5');
      expect(nyDate).toContain('сентября');
      expect(tokyoDate).not.toBe(nyDate);
    });

    it('does not include timeZone when omitted and forwards custom options as-is', () => {
      const formatted = formatValueDate(
        '2026-09-05T12:00:00.000Z',
        undefined,
        { month: 'short', day: 'numeric', year: 'numeric' },
        'ru',
      );
      expect(formatted).toContain('5');
      expect(formatted).toContain('сент');
      expect(formatted).toContain('2026');
    });

    it('prioritizes timeZone argument over conflicting options.timeZone', () => {
      // timeZone argument is Asia/Tokyo (date is 6th), but options has America/New_York (date is 5th)
      const formatted = formatValueDate(
        isoLateNight,
        'Asia/Tokyo',
        { timeZone: 'America/New_York' },
        'ru',
      );
      expect(formatted).toContain('6');
      expect(formatted).toContain('сентября');
      expect(formatted).not.toContain('5 сентября');
    });

    it('uses current fallback locale when locale argument is omitted', async () => {
      const isoNoon = '2026-09-05T12:00:00.000Z';

      await changeLanguage('ru');
      const ruFormatted = formatValueDate(isoNoon, 'UTC', { month: 'long' });
      expect(ruFormatted).toContain('сентября');

      await changeLanguage('en');
      const enFormatted = formatValueDate(isoNoon, 'UTC', { month: 'long' });
      expect(enFormatted).toContain('September');
    });

    it('uses explicitly provided locale regardless of active system locale', async () => {
      const isoNoon = '2026-09-05T12:00:00.000Z';

      await changeLanguage('ru');
      const enExplicit = formatValueDate(isoNoon, 'UTC', { month: 'long' }, 'en');
      expect(enExplicit).toContain('September');
      expect(enExplicit).not.toContain('сентября');

      await changeLanguage('en');
      const ruExplicit = formatValueDate(isoNoon, 'UTC', { month: 'long' }, 'ru');
      expect(ruExplicit).toContain('сентября');
      expect(ruExplicit).not.toContain('September');
    });

    it('formats date only and does not display time parts', () => {
      const dateOnly = formatValueDate(isoLateNight, 'UTC', undefined, 'ru');
      expect(dateOnly).toContain('5');
      expect(dateOnly).toContain('сентября');
      expect(dateOnly).not.toContain('23:30');
      expect(dateOnly).not.toContain(':');
    });
  });

  // =========================================================================
  // 2. formatValueDateTime
  // =========================================================================
  describe('formatValueDateTime', () => {
    const isoLateNight = '2026-09-05T23:30:00.000Z';

    it('includes explicit timeZone in format options affecting both date and time', () => {
      // 23:30 UTC -> 08:30 next day in Tokyo
      const tokyoDateTime = formatValueDateTime(isoLateNight, 'Asia/Tokyo', undefined, 'ru');
      expect(tokyoDateTime).toContain('6');
      expect(tokyoDateTime).toContain('08:30');

      // 23:30 UTC -> 19:30 same day in New York
      const nyDateTime = formatValueDateTime(isoLateNight, 'America/New_York', undefined, 'ru');
      expect(nyDateTime).toContain('5');
      expect(nyDateTime).toContain('19:30');

      // 23:30 UTC -> 23:30 in UTC
      const utcDateTime = formatValueDateTime(isoLateNight, 'UTC', undefined, 'ru');
      expect(utcDateTime).toContain('5');
      expect(utcDateTime).toContain('23:30');
    });

    it('does not include timeZone when omitted and forwards custom options as-is', () => {
      const formatted = formatValueDateTime(
        '2026-09-05T12:00:00.000Z',
        undefined,
        { hour12: false },
        'ru',
      );
      expect(formatted).toContain('2026');
      expect(formatted).toContain('12:00');
    });

    it('prioritizes timeZone argument over conflicting options.timeZone', () => {
      // Argument is Asia/Tokyo (08:30), options is America/New_York (19:30)
      const formatted = formatValueDateTime(
        isoLateNight,
        'Asia/Tokyo',
        { timeZone: 'America/New_York' },
        'ru',
      );
      expect(formatted).toContain('08:30');
      expect(formatted).toContain('6');
      expect(formatted).not.toContain('19:30');
    });

    it('uses current fallback locale when locale argument is omitted', async () => {
      const isoNoon = '2026-09-05T12:00:00.000Z';

      await changeLanguage('ru');
      const ruFormatted = formatValueDateTime(isoNoon, 'UTC');
      expect(ruFormatted).toContain('сент.');
      expect(ruFormatted).toContain('12:00');

      await changeLanguage('en');
      const enFormatted = formatValueDateTime(isoNoon, 'UTC');
      expect(enFormatted).toContain('Sep');
      expect(enFormatted).toContain('12:00');
    });

    it('uses explicitly provided locale regardless of active system locale', async () => {
      const isoNoon = '2026-09-05T12:00:00.000Z';

      await changeLanguage('ru');
      const enExplicit = formatValueDateTime(isoNoon, 'UTC', undefined, 'en');
      expect(enExplicit).toContain('Sep');
      expect(enExplicit).not.toContain('сент');

      await changeLanguage('en');
      const ruExplicit = formatValueDateTime(isoNoon, 'UTC', undefined, 'ru');
      expect(ruExplicit).toContain('сент');
      expect(ruExplicit).not.toContain('Sep');
    });

    it('displays time components distinguishing it from formatValueDate', () => {
      const dateTimeOutput = formatValueDateTime(isoLateNight, 'UTC', undefined, 'ru');
      const dateOnlyOutput = formatValueDate(isoLateNight, 'UTC', undefined, 'ru');

      expect(dateTimeOutput).toContain('23:30');
      expect(dateOnlyOutput).not.toContain('23:30');
      expect(dateTimeOutput).not.toBe(dateOnlyOutput);
    });
  });

  // =========================================================================
  // 3. formatRelativeTime
  // =========================================================================
  describe('formatRelativeTime', () => {
    const baseDate = new Date('2026-09-05T12:00:00.000Z');

    it('returns empty string when value is invalid or unparseable', () => {
      expect(formatRelativeTime('invalid-date-string', baseDate, 'ru')).toBe('');
      expect(formatRelativeTime('not-a-timestamp', baseDate, 'en')).toBe('');
      expect(formatRelativeTime(new Date(NaN), baseDate, 'ru')).toBe('');
    });

    it('returns empty string when reference baseDate is invalid or unparseable', () => {
      const validTarget = new Date('2026-09-05T12:05:00.000Z');
      expect(formatRelativeTime(validTarget, 'invalid-base-point', 'ru')).toBe('');
      expect(formatRelativeTime(validTarget, new Date(NaN), 'ru')).toBe('');
      expect(formatRelativeTime(validTarget, 'not-a-date', 'en')).toBe('');
    });

    it('returns empty string when both value and baseDate are invalid', () => {
      expect(formatRelativeTime('bad-value', 'bad-base', 'ru')).toBe('');
      expect(formatRelativeTime(new Date(NaN), new Date(NaN), 'en')).toBe('');
    });

    it('formats relative intervals deterministically with explicit baseDate', () => {
      // 5 minutes in the future
      const future5Min = new Date('2026-09-05T12:05:00.000Z');
      expect(formatRelativeTime(future5Min, baseDate, 'ru')).toBe('через 5 минут');
      expect(formatRelativeTime(future5Min, baseDate, 'en')).toBe('in 5 minutes');

      // 5 minutes in the past
      const past5Min = new Date('2026-09-05T11:55:00.000Z');
      expect(formatRelativeTime(past5Min, baseDate, 'ru')).toBe('5 минут назад');
      expect(formatRelativeTime(past5Min, baseDate, 'en')).toBe('5 minutes ago');

      // 1 day in the past (yesterday)
      const yesterday = new Date('2026-09-04T12:00:00.000Z');
      expect(formatRelativeTime(yesterday, baseDate, 'ru')).toBe('вчера');
      expect(formatRelativeTime(yesterday, baseDate, 'en')).toBe('yesterday');

      // 1 day in the future (tomorrow)
      const tomorrow = new Date('2026-09-06T12:00:00.000Z');
      expect(formatRelativeTime(tomorrow, baseDate, 'ru')).toBe('завтра');
      expect(formatRelativeTime(tomorrow, baseDate, 'en')).toBe('tomorrow');

      // 10 seconds in the future
      const future10Sec = new Date('2026-09-05T12:00:10.000Z');
      expect(formatRelativeTime(future10Sec, baseDate, 'ru')).toBe('через 10 секунд');
      expect(formatRelativeTime(future10Sec, baseDate, 'en')).toBe('in 10 seconds');
    });

    it('uses fallback current locale when locale parameter is omitted', async () => {
      const past5Min = new Date('2026-09-05T11:55:00.000Z');

      await changeLanguage('ru');
      expect(formatRelativeTime(past5Min, baseDate)).toBe('5 минут назад');

      await changeLanguage('en');
      expect(formatRelativeTime(past5Min, baseDate)).toBe('5 minutes ago');
    });
  });

  // =========================================================================
  // 4. FormContext & useFormContext
  // =========================================================================
  describe('FormContext & useFormContext', () => {
    it('returns null and does not throw when useFormContext is called outside provider', () => {
      let capturedContext: FormInstance<Record<string, unknown>> | null | undefined = undefined;

      const ConsumerOutside = () => {
        capturedContext = useFormContext();
        return null;
      };

      expect(() => {
        renderToStaticMarkup(React.createElement(ConsumerOutside));
      }).not.toThrow();

      expect(capturedContext).toBeNull();
      expect(capturedContext).toBe(null);
    });

    it('returns the exact form instance when useFormContext is called within FormContext.Provider', () => {
      const formInstance = createForm({
        initialValues: { username: 'test-user', age: 30 },
      });

      let capturedContext: FormInstance<Record<string, unknown>> | null | undefined = undefined;

      const ConsumerInside = () => {
        capturedContext = useFormContext();
        return null;
      };

      renderToStaticMarkup(
        React.createElement(
          FormContext.Provider,
          { value: formInstance },
          React.createElement(ConsumerInside),
        ),
      );

      expect(capturedContext).not.toBeNull();
      expect(capturedContext).toBe(formInstance);
      expect(capturedContext?.values['username']).toBe('test-user');
    });

    it('resolves closest provider when FormContext.Provider is nested', () => {
      const outerForm = createForm({ initialValues: { scope: 'outer' } });
      const innerForm = createForm({ initialValues: { scope: 'inner' } });

      let capturedOuter: FormInstance<Record<string, unknown>> | null | undefined = undefined;
      let capturedInner: FormInstance<Record<string, unknown>> | null | undefined = undefined;

      const OuterConsumer = () => {
        capturedOuter = useFormContext();
        return null;
      };

      const InnerConsumer = () => {
        capturedInner = useFormContext();
        return null;
      };

      renderToStaticMarkup(
        React.createElement(
          FormContext.Provider,
          { value: outerForm },
          React.createElement(OuterConsumer),
          React.createElement(
            FormContext.Provider,
            { value: innerForm },
            React.createElement(InnerConsumer),
          ),
        ),
      );

      expect(capturedOuter).toBe(outerForm);
      expect(capturedInner).toBe(innerForm);
      expect(capturedOuter).not.toBe(capturedInner);
    });

    it('allows providing explicit null value through Provider', () => {
      let capturedValue: FormInstance<Record<string, unknown>> | null | undefined = undefined;

      const Consumer = () => {
        capturedValue = useFormContext();
        return null;
      };

      renderToStaticMarkup(
        React.createElement(
          FormContext.Provider,
          { value: null },
          React.createElement(Consumer),
        ),
      );

      expect(capturedValue).toBeNull();
    });
  });
});
