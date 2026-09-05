import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  amountMinorToMajor,
  changeLanguage,
  createI18nInstance,
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatTime,
  getCurrentLocale,
  getNamespaceResource,
  i18n,
  localizeError,
  localizeRole,
  localizeStatus,
  localizeValidation,
  majorToAmountMinor,
  NAMESPACES,
  normalizeLocale,
  normalizeSpaces,
  resolveLocale,
  SUPPORTED_LOCALES,
  t,
} from '../index.js';

describe('i18n infrastructure (KRONA-DEV-04)', () => {
  beforeEach(async () => {
    // Reset global instance to default locale before each test
    await changeLanguage(DEFAULT_LOCALE);
  });

  describe('Configuration & Namespaces', () => {
    it('defines supported locales and fallbacks', () => {
      expect(i18n).toBeDefined();
      expect(SUPPORTED_LOCALES).toEqual(['ru', 'en']);
      expect(DEFAULT_LOCALE).toBe('ru');
      expect(FALLBACK_LOCALE).toBe('ru');
    });

    it('registers all required domain namespaces', () => {
      const required = [
        'common',
        'navigation',
        'crm',
        'settings',
        'validation',
        'errors',
        'updates',
      ];
      expect(NAMESPACES).toEqual(expect.arrayContaining(required));
    });

    it('loads dictionaries for all namespaces in both ru and en', () => {
      for (const locale of SUPPORTED_LOCALES) {
        for (const ns of NAMESPACES) {
          const res = getNamespaceResource(locale, ns);
          expect(res).toBeDefined();
          expect(Object.keys(res).length).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('Locale Detection Priority Chain (KRONA-002 §29)', () => {
    it('normalizes arbitrary locale strings correctly', () => {
      expect(normalizeLocale('ru')).toBe('ru');
      expect(normalizeLocale('ru-RU')).toBe('ru');
      expect(normalizeLocale('RU_ru')).toBe('ru');
      expect(normalizeLocale('en')).toBe('en');
      expect(normalizeLocale('en-US')).toBe('en');
      expect(normalizeLocale('en_GB')).toBe('en');
      expect(normalizeLocale('fr')).toBeNull();
      expect(normalizeLocale(null)).toBeNull();
      expect(normalizeLocale(undefined)).toBeNull();
    });

    it('priority 1: user.locale overrides tenant, browser and fallback', () => {
      const resolved = resolveLocale({
        user: { locale: 'en' },
        tenant: { default_locale: 'ru' },
        browserLocale: 'ru-RU',
        storageLocale: 'ru',
      });
      expect(resolved).toBe('en');
    });

    it('priority 2: persisted storage locale overrides tenant and browser when user.locale is not set', () => {
      const resolved = resolveLocale({
        user: { locale: null },
        storageLocale: 'en',
        tenant: { default_locale: 'ru' },
        browserLocale: 'ru-RU',
      });
      expect(resolved).toBe('en');
    });

    it('priority 3: tenant.default_locale overrides browser when user/storage is not set', () => {
      const resolved = resolveLocale({
        user: null,
        storageLocale: null,
        tenant: { default_locale: 'en' },
        browserLocale: 'ru-RU',
      });
      expect(resolved).toBe('en');
    });

    it('priority 4: browser locale takes effect when user, storage and tenant are absent', () => {
      const resolved = resolveLocale({
        user: null,
        storageLocale: null,
        tenant: null,
        browserLocale: 'en-US',
      });
      expect(resolved).toBe('en');
    });

    it('priority 5: falls back to ru when nothing is specified or all are invalid', () => {
      // Node 21+ определяет глобальный `navigator`, поэтому последний шаг цепочки
      // подхватывает язык машины, на которой идёт прогон: на русской системе тест
      // проходил бы и при сломанном откате, а в контейнере CI (английская локаль)
      // возвращался бы `en`. Снимаем окружение хоста, чтобы проверять логику отката,
      // а не настройки машины.
      vi.stubGlobal('navigator', undefined);
      try {
        const resolved = resolveLocale({
          user: { locale: 'invalid-lang' },
          storageLocale: 'unknown',
          tenant: { default_locale: 'xyz' },
          browserLocale: 'de-DE',
        });
        expect(resolved).toBe('ru');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('priority 4 не берёт язык хоста, когда контекст пуст (сервер не браузер)', () => {
      vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] });
      try {
        expect(resolveLocale({})).toBe('ru');
      } finally {
        vi.unstubAllGlobals();
      }
      vi.stubGlobal('navigator', { language: 'ru-RU', languages: ['ru-RU'] });
      try {
        expect(resolveLocale({})).toBe('ru');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('priority 4: берёт язык браузера, когда window и document существуют', () => {
      vi.stubGlobal('window', { document: {} });
      vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] });
      try {
        expect(resolveLocale({})).toBe('en');
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe('Language Switching & Persistence (KRONA-002 §30)', () => {
    it('switches language and translates immediately', async () => {
      expect(getCurrentLocale()).toBe('ru');
      expect(t('common:actions.save')).toBe('Сохранить');
      expect(t('navigation:dashboard')).toBe('Панель управления');

      await changeLanguage('en');

      expect(getCurrentLocale()).toBe('en');
      expect(t('common:actions.save')).toBe('Save');
      expect(t('navigation:dashboard')).toBe('Dashboard');

      await changeLanguage('ru');
      expect(getCurrentLocale()).toBe('ru');
      expect(t('common:actions.save')).toBe('Сохранить');
    });

    it('creates isolated instances with independent locale', () => {
      const ruInstance = createI18nInstance({}, { user: { locale: 'ru' } });
      const enInstance = createI18nInstance({}, { user: { locale: 'en' } });

      expect(ruInstance.t('common:actions.cancel')).toBe('Отмена');
      expect(enInstance.t('common:actions.cancel')).toBe('Cancel');
    });
  });

  describe('Locale-Aware Formatters (KRONA-002 §31–34)', () => {
    it('formats dates according to locale and timezone (§31)', () => {
      const date = new Date(Date.UTC(2026, 8, 4, 12, 0, 0)); // September 4, 2026

      const ruDate = formatDate(date, { timeZone: 'UTC' }, 'ru');
      const enDate = formatDate(date, { timeZone: 'UTC' }, 'en');

      // ru -> 4 сентября 2026 г.
      expect(ruDate).toContain('4 сентября 2026');
      // en -> September 4, 2026
      expect(enDate).toBe('September 4, 2026');
    });

    it('formats time and datetime with timezone', () => {
      const date = new Date(Date.UTC(2026, 8, 4, 15, 30, 0));
      const ruTime = formatTime(date, { timeZone: 'UTC' }, 'ru');
      const enTime = formatTime(date, { timeZone: 'UTC' }, 'en');

      expect(ruTime).toBe('15:30');
      expect(enTime).toMatch(/3:30\s*PM/i);

      const ruDateTime = formatDateTime(date, { timeZone: 'UTC' }, 'ru');
      expect(ruDateTime).toContain('2026');
    });

    it('formats numbers with locale thousands and decimal separators (§32)', () => {
      const num = 1234567.89;

      const ruNum = normalizeSpaces(formatNumber(num, {}, 'ru'));
      const enNum = formatNumber(num, {}, 'en');

      // ru: space as thousands separator, comma as decimal
      expect(ruNum).toBe('1 234 567,89');
      // en: comma as thousands separator, dot as decimal
      expect(enNum).toBe('1,234,567.89');
    });

    it('converts amount_minor to major and vice versa without rounding errors', () => {
      // 12450.00 RUB = 1245000 minor units
      expect(amountMinorToMajor(1245000n, 'RUB')).toBe(12450);
      expect(amountMinorToMajor(1245000, 'USD')).toBe(12450);
      expect(amountMinorToMajor('1245000', 'EUR')).toBe(12450);

      expect(majorToAmountMinor(12450, 'RUB')).toBe(1245000n);

      // JPY (0 minor units)
      expect(amountMinorToMajor(12450, 'JPY')).toBe(12450);
      expect(majorToAmountMinor(12450, 'JPY')).toBe(12450n);

      // KWD (3 minor units)
      expect(amountMinorToMajor(12450000, 'KWD')).toBe(12450);
      expect(majorToAmountMinor(12450, 'KWD')).toBe(12450000n);
    });

    it('formats currency from amount_minor + currency code (§33)', () => {
      const minorAmount = 1245000n; // 12 450.00

      const ruRub = normalizeSpaces(formatCurrency(minorAmount, 'RUB', {}, 'ru'));
      const enUsd = formatCurrency(minorAmount, 'USD', {}, 'en');

      // ru-RU + RUB -> 12 450,00 ₽
      expect(ruRub).toBe('12 450,00 ₽');
      // en-US + USD -> $12,450.00
      expect(enUsd).toBe('$12,450.00');
    });

    it('formats percentages (§34)', () => {
      // Decimal fraction (0.125 = 12.5%)
      const ruPct = normalizeSpaces(
        formatPercent(0.125, { minimumFractionDigits: 1, maximumFractionDigits: 1 }, 'ru'),
      );
      const enPct = formatPercent(
        0.125,
        { minimumFractionDigits: 1, maximumFractionDigits: 1 },
        'en',
      );

      // ru -> 12,5 %
      expect(ruPct).toBe('12,5 %');
      // en -> 12.5%
      expect(enPct).toBe('12.5%');

      // Direct percentage value with isDecimal: false (12.5 = 12.5%)
      const ruPctDirect = normalizeSpaces(
        formatPercent(12.5, { isDecimal: false, minimumFractionDigits: 1 }, 'ru'),
      );
      expect(ruPctDirect).toBe('12,5 %');
    });
  });

  describe('Pluralization (KRONA-002 §35)', () => {
    it('handles Russian plural rules: 1 / 2 / 5 and 21 / 22 / 25', async () => {
      await changeLanguage('ru');

      expect(t('crm:contacts.count', { count: 1 })).toBe('1 контакт');
      expect(t('crm:contacts.count', { count: 2 })).toBe('2 контакта');
      expect(t('crm:contacts.count', { count: 3 })).toBe('3 контакта');
      expect(t('crm:contacts.count', { count: 4 })).toBe('4 контакта');
      expect(t('crm:contacts.count', { count: 5 })).toBe('5 контактов');
      expect(t('crm:contacts.count', { count: 11 })).toBe('11 контактов');
      expect(t('crm:contacts.count', { count: 21 })).toBe('21 контакт');
      expect(t('crm:contacts.count', { count: 22 })).toBe('22 контакта');
      expect(t('crm:contacts.count', { count: 25 })).toBe('25 контактов');
    });

    it('handles English plural rules: 1 / other', async () => {
      await changeLanguage('en');

      expect(t('crm:contacts.count', { count: 1 })).toBe('1 contact');
      expect(t('crm:contacts.count', { count: 2 })).toBe('2 contacts');
      expect(t('crm:contacts.count', { count: 5 })).toBe('5 contacts');
      expect(t('crm:contacts.count', { count: 21 })).toBe('21 contacts');
    });
  });

  describe('Interpolation (KRONA-002 §36)', () => {
    it('interpolates variables into translated strings', async () => {
      await changeLanguage('ru');
      expect(t('updates:versionAvailable', { version: '0.4.2' })).toBe('Доступна версия 0.4.2');

      await changeLanguage('en');
      expect(t('updates:versionAvailable', { version: '0.4.2' })).toBe('Version 0.4.2 is available');
    });
  });

  describe('Domain & Error Mapping Helpers (§37–40)', () => {
    it('maps backend error codes to translated strings (§37)', async () => {
      await changeLanguage('ru');
      expect(localizeError('CRM_CONTACT_NOT_FOUND')).toBe('Контакт не найден');

      await changeLanguage('en');
      expect(localizeError('CRM_CONTACT_NOT_FOUND')).toBe('Contact not found');

      // Fallback for unknown code
      expect(localizeError('UNKNOWN_CODE', { fallback: 'Custom fallback' })).toBe('Custom fallback');
    });

    it('maps validation codes to translated strings (§38)', async () => {
      await changeLanguage('ru');
      expect(localizeValidation('REQUIRED')).toBe('Поле обязательно для заполнения');
      expect(localizeValidation('MIN_LENGTH', { min: 5 })).toBe('Минимальная длина: 5 символов');

      await changeLanguage('en');
      expect(localizeValidation('REQUIRED')).toBe('This field is required');
      expect(localizeValidation('MIN_LENGTH', { min: 5 })).toBe('Minimum length is 5 characters');
    });

    it('maps domain status machine values without mutating data values (§39)', async () => {
      await changeLanguage('ru');
      expect(localizeStatus('WON', { domain: 'crm.deals' })).toBe('Выиграна');
      expect(localizeStatus('ACTIVE')).toBe('Активен');

      await changeLanguage('en');
      expect(localizeStatus('WON', { domain: 'crm.deals' })).toBe('Won');
      expect(localizeStatus('ACTIVE')).toBe('Active');
    });

    it('maps system roles to translated strings (§40)', async () => {
      await changeLanguage('ru');
      expect(localizeRole('ADMIN')).toBe('Администратор');
      expect(localizeRole('OWNER')).toBe('Владелец');

      await changeLanguage('en');
      expect(localizeRole('ADMIN')).toBe('Admin');
      expect(localizeRole('OWNER')).toBe('Owner');
    });
  });
});
