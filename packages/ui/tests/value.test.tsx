import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage, normalizeSpaces } from '@krona/config/i18n';
import {
  EmptyValue,
  MoneyValue,
  DateValue,
  DateTimeValue,
  RelativeTime,
  StatusBadge,
  DescriptionList,
  minorToDecimalString,
  formatMoneyTransport,
  formatRelativeTime,
  getStatusVariant,
  DEFAULT_EMPTY_PLACEHOLDER,
} from '../src/index.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('KRONA-DEV-27 Value Display & Entity Cards (W-27)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  describe('EmptyValue component', () => {
    it('renders default dash placeholder and accessible label', () => {
      const html = renderToStaticMarkup(<EmptyValue />);
      expect(html).toContain('class="krona-empty-value"');
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(html).toContain('aria-label="Не указано"');
    });

    it('renders custom placeholder and respects language change', async () => {
      await changeLanguage('en');
      const html = renderToStaticMarkup(<EmptyValue placeholder="N/A" />);
      expect(html).toContain('N/A');
      expect(html).toContain('aria-label="Not specified"');
    });
  });

  describe('minorToDecimalString helper', () => {
    it('handles various digits and fractions without precision loss', () => {
      expect(minorToDecimalString('0', 2)).toBe('0.00');
      expect(minorToDecimalString('5', 2)).toBe('0.05');
      expect(minorToDecimalString('50', 2)).toBe('0.50');
      expect(minorToDecimalString('12345', 2)).toBe('123.45');
      expect(minorToDecimalString('-5', 2)).toBe('-0.05');
      expect(minorToDecimalString('-12345', 2)).toBe('-123.45');
      expect(minorToDecimalString('12345', 0)).toBe('12345');
      expect(minorToDecimalString('12345', 3)).toBe('12.345');
    });

    it('handles arbitrary large amounts beyond Number.MAX_SAFE_INTEGER', () => {
      // 9_007_199_254_740_992 rubles + 5 kopecks
      const bigMinor = '900719925474099205';
      expect(minorToDecimalString(bigMinor, 2)).toBe('9007199254740992.05');
    });
  });

  describe('MoneyValue component & formatMoneyTransport', () => {
    it('formats standard RUB amounts via MoneyTransport shape', () => {
      const transport = {
        amount_minor: '1245000',
        currency_code: 'RUB',
      };
      const html = renderToStaticMarkup(<MoneyValue value={transport} />);
      const text = normalizeSpaces(html);
      expect(text).toContain('12 450,00 ₽');
      expect(html).toContain('class="krona-money-value"');
    });

    it('formats USD in English locale', async () => {
      await changeLanguage('en');
      const transport = {
        amount_minor: '1245000',
        currency_code: 'USD',
      };
      const html = renderToStaticMarkup(<MoneyValue value={transport} />);
      const text = normalizeSpaces(html);
      expect(text).toContain('$12,450.00');
    });

    it('formats 0 minor units currency (JPY)', () => {
      const transport = {
        amount_minor: '500',
        currency_code: 'JPY',
      };
      const formatted = normalizeSpaces(formatMoneyTransport(transport, { locale: 'ru-RU' }));
      expect(formatted).toContain('500');
      expect(formatted).toContain('¥');
    });

    it('formats 3 minor units currency (BHD)', () => {
      const transport = {
        amount_minor: '12345',
        currency_code: 'BHD',
      };
      const formatted = normalizeSpaces(formatMoneyTransport(transport, { locale: 'en-US' }));
      expect(formatted).toContain('12.345');
    });

    it('strictly preserves precision for amounts exceeding Number.MAX_SAFE_INTEGER (> 2^53 - 1)', () => {
      // 9_007_199_254_740_992 is 2^53, larger than Number.MAX_SAFE_INTEGER (9007199254740991)
      const bigAmountMinor = '900719925474099205'; // with 05 fraction
      const transport = {
        amount_minor: bigAmountMinor,
        currency_code: 'RUB',
      };
      const html = renderToStaticMarkup(<MoneyValue value={transport} />);
      const text = normalizeSpaces(html);
      // In Russian locale, thousands are separated by space, fraction by comma
      expect(text).toContain('9 007 199 254 740 992,05 ₽');
    });

    it('supports direct amountMinor and currencyCode props', () => {
      const html = renderToStaticMarkup(<MoneyValue amountMinor="250000" currencyCode="EUR" locale="de-DE" />);
      const text = normalizeSpaces(html);
      expect(text).toContain('2.500,00');
      expect(text).toContain('€');
    });

    it('renders EmptyValue when value is null or empty', () => {
      const htmlNull = renderToStaticMarkup(<MoneyValue value={null} />);
      expect(htmlNull).toContain('class="krona-empty-value"');
      expect(htmlNull).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlEmpty = renderToStaticMarkup(<MoneyValue amountMinor="" />);
      expect(htmlEmpty).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });
  });

  describe('DateValue and DateTimeValue with explicit timezones', () => {
    // 2026-09-05T12:00:00Z
    const fixedIso = '2026-09-05T12:00:00.000Z';

    it('formats DateValue with explicit timeZone parameter', () => {
      const htmlUtc = renderToStaticMarkup(<DateValue value={fixedIso} timeZone="UTC" />);
      expect(htmlUtc).toContain('<time');
      expect(htmlUtc).toContain('class="krona-date-value"');
      expect(htmlUtc).toContain('5 сентября 2026');

      // Test across date line: in Tokyo (UTC+9) 12:00 UTC is 21:00 (still 5th)
      const htmlTokyo = renderToStaticMarkup(<DateValue value={fixedIso} timeZone="Asia/Tokyo" />);
      expect(htmlTokyo).toContain('5 сентября 2026');
    });

    it('formats DateTimeValue with explicit timeZone parameter', () => {
      // 12:00 UTC -> 15:00 in Moscow (UTC+3)
      const htmlMsk = renderToStaticMarkup(<DateTimeValue value={fixedIso} timeZone="Europe/Moscow" />);
      const textMsk = normalizeSpaces(htmlMsk);
      expect(textMsk).toContain('15:00');

      // 12:00 UTC -> 08:00 in New York (UTC-4 in daylight saving)
      const htmlNy = renderToStaticMarkup(<DateTimeValue value={fixedIso} timeZone="America/New_York" />);
      const textNy = normalizeSpaces(htmlNy);
      expect(textNy).toContain('08:00');
    });

    it('renders EmptyValue when date is missing or null', () => {
      const htmlNull = renderToStaticMarkup(<DateValue value={null} />);
      expect(htmlNull).toContain(DEFAULT_EMPTY_PLACEHOLDER);

      const htmlDtNull = renderToStaticMarkup(<DateTimeValue value={undefined} />);
      expect(htmlDtNull).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });
  });

  describe('RelativeTime component', () => {
    const base = new Date('2026-09-05T12:00:00.000Z');

    it('formats past and future dates accurately', () => {
      const fiveMinAgo = new Date('2026-09-05T11:55:00.000Z');
      const textRu = formatRelativeTime(fiveMinAgo, base, 'ru');
      expect(textRu).toContain('5 минут назад');

      const textEn = formatRelativeTime(fiveMinAgo, base, 'en');
      expect(textEn).toContain('5 minutes ago');

      const yesterday = new Date('2026-09-04T12:00:00.000Z');
      expect(formatRelativeTime(yesterday, base, 'ru')).toContain('вчера');
      expect(formatRelativeTime(yesterday, base, 'en')).toContain('yesterday');

      const tomorrow = new Date('2026-09-06T12:00:00.000Z');
      expect(formatRelativeTime(tomorrow, base, 'ru')).toContain('завтра');
      expect(formatRelativeTime(tomorrow, base, 'en')).toContain('tomorrow');
    });

    it('renders title attribute with full datetime and empty fallback when missing', () => {
      const target = new Date('2026-09-05T11:55:00.000Z');
      const html = renderToStaticMarkup(<RelativeTime value={target} baseDate={base} />);
      expect(html).toContain('class="krona-relative-time"');
      expect(html).toContain('title=');
      expect(html).toContain('5 минут назад');

      const htmlNull = renderToStaticMarkup(<RelativeTime value={null} />);
      expect(htmlNull).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });
  });

  describe('StatusBadge component & unknown status safety', () => {
    it('renders known statuses with localized labels and matching variants', async () => {
      const htmlActive = renderToStaticMarkup(<StatusBadge status="active" />);
      expect(htmlActive).toContain('krona-badge--success');
      expect(htmlActive).toContain('Активен');

      const htmlPending = renderToStaticMarkup(<StatusBadge status="pending" />);
      expect(htmlPending).toContain('krona-badge--warning');
      expect(htmlPending).toContain('В ожидании');

      const htmlCancelled = renderToStaticMarkup(<StatusBadge status="cancelled" />);
      expect(htmlCancelled).toContain('krona-badge--danger');
      expect(htmlCancelled).toContain('Отменено');

      await changeLanguage('en');
      const htmlActiveEn = renderToStaticMarkup(<StatusBadge status="active" />);
      expect(htmlActiveEn).toContain('Active');
    });

    it('handles unknown status gracefully: displays value as-is and does NOT crash or throw', () => {
      const unknownMachineStatus = 'CUSTOM_UNKNOWN_STATUS_CODE';
      let html = '';
      expect(() => {
        html = renderToStaticMarkup(<StatusBadge status={unknownMachineStatus} />);
      }).not.toThrow();

      expect(html).toContain('krona-status-badge');
      expect(html).toContain('krona-badge--default');
      expect(html).toContain('CUSTOM_UNKNOWN_STATUS_CODE');
    });

    it('renders EmptyValue when status is missing', () => {
      const html = renderToStaticMarkup(<StatusBadge status="" />);
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('maps known statuses to BadgeVariant and unknown to default', () => {
      expect(getStatusVariant('active')).toBe('success');
      expect(getStatusVariant('IN_PROGRESS')).toBe('warning');
      expect(getStatusVariant('cancelled')).toBe('danger');
      expect(getStatusVariant('processing')).toBe('info');
      expect(getStatusVariant('vip')).toBe('gold');
      expect(getStatusVariant('SOME_UNKNOWN_CODE')).toBe('default');
    });
  });

  describe('DescriptionList component', () => {
    it('renders semantic dl, dt, and dd linked by aria-labelledby', () => {
      const items = [
        { id: 'name', label: 'Полное имя', value: 'Иван Иванов' },
        { id: 'balance', label: 'Баланс', value: <MoneyValue amountMinor="50000" currencyCode="RUB" /> },
        { id: 'notes', label: 'Заметки', value: null },
      ];

      const html = renderToStaticMarkup(
        <DescriptionList title="Данные клиента" items={items} columns={2} density="comfortable" />,
      );

      expect(html).toContain('<dl class="krona-description-list krona-description-list--cols-2 krona-description-list--comfortable"');
      expect(html).toContain('<h3 id="krona-dl-title-');
      expect(html).toContain('Данные клиента');

      // Label and value linked
      expect(html).toContain('id="krona-dl-label-name"');
      expect(html).toContain('aria-labelledby="krona-dl-label-name"');
      expect(html).toContain('Иван Иванов');

      // Money component inside
      const text = normalizeSpaces(html);
      expect(text).toContain('500,00 ₽');

      // Null value renders EmptyValue
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('ensures long values wrap with break-word styles', () => {
      const items = [
        {
          id: 'long',
          label: 'URL',
          value: 'https://very-long-subdomain.domain-name.example.com/very/long/path/with/parameters?token=abcdef1234567890',
        },
      ];
      const html = renderToStaticMarkup(<DescriptionList items={items} />);
      expect(html).toContain('overflow-wrap:break-word');
      expect(html).toContain('word-break:break-word');
    });
  });

  describe('Codebase Invariants: No forbidden number operations in new files', () => {
    it('verifies toFixed, parseFloat, and Number( are strictly absent in new files', () => {
      const filesToCheck = [
        '../src/value/types.ts',
        '../src/value/formatters.ts',
        '../src/components/EmptyValue.tsx',
        '../src/components/MoneyValue.tsx',
        '../src/components/DateValue.tsx',
        '../src/components/DateTimeValue.tsx',
        '../src/components/RelativeTime.tsx',
        '../src/components/StatusBadge.tsx',
        '../src/components/DescriptionList.tsx',
      ];

      const forbiddenRegex = /toFixed|parseFloat|Number\(/;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = forbiddenRegex.exec(content);
        expect(match, `File ${relPath} must not contain toFixed/parseFloat/Number(`).toBeNull();
      }
    });

    it('verifies zero raw Cyrillic strings in new code files', () => {
      const filesToCheck = [
        '../src/value/types.ts',
        '../src/value/formatters.ts',
        '../src/components/EmptyValue.tsx',
        '../src/components/MoneyValue.tsx',
        '../src/components/DateValue.tsx',
        '../src/components/DateTimeValue.tsx',
        '../src/components/RelativeTime.tsx',
        '../src/components/StatusBadge.tsx',
        '../src/components/DescriptionList.tsx',
      ];

      const cyrillicRegex = /[а-яё]/i;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = cyrillicRegex.exec(content);
        expect(match, `File ${relPath} must not contain raw Cyrillic characters`).toBeNull();
      }
    });
  });
});
