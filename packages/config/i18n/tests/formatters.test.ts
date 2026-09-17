import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  getCurrencyMinorUnits,
  getIntlLocale,
  LOCALE_INTL_TAGS,
} from '../index.js';

describe('i18n formatters (FND-CFG-32)', () => {
  describe('getCurrencyMinorUnits', () => {
    it('returns 0 minor units for zero-decimal currencies: JPY, KRW, VND, CLP', () => {
      expect(getCurrencyMinorUnits('JPY')).toBe(0);
      expect(getCurrencyMinorUnits('KRW')).toBe(0);
      expect(getCurrencyMinorUnits('VND')).toBe(0);
      expect(getCurrencyMinorUnits('CLP')).toBe(0);
    });

    it('returns 3 minor units for three-decimal currencies: BHD, JOD, KWD, OMR, TND', () => {
      expect(getCurrencyMinorUnits('BHD')).toBe(3);
      expect(getCurrencyMinorUnits('JOD')).toBe(3);
      expect(getCurrencyMinorUnits('KWD')).toBe(3);
      expect(getCurrencyMinorUnits('OMR')).toBe(3);
      expect(getCurrencyMinorUnits('TND')).toBe(3);
    });

    it('returns 2 minor units for standard two-decimal currencies: RUB, USD, EUR and others', () => {
      expect(getCurrencyMinorUnits('RUB')).toBe(2);
      expect(getCurrencyMinorUnits('USD')).toBe(2);
      expect(getCurrencyMinorUnits('EUR')).toBe(2);
      expect(getCurrencyMinorUnits('GBP')).toBe(2);
      expect(getCurrencyMinorUnits('CNY')).toBe(2);
      expect(getCurrencyMinorUnits('KZT')).toBe(2);
      expect(getCurrencyMinorUnits('BYN')).toBe(2);
      expect(getCurrencyMinorUnits('AMD')).toBe(2);
      expect(getCurrencyMinorUnits('GEL')).toBe(2);
      expect(getCurrencyMinorUnits('UZS')).toBe(2);
      expect(getCurrencyMinorUnits('AED')).toBe(2);
      expect(getCurrencyMinorUnits('TRY')).toBe(2);
    });

    it('normalizes currency code to uppercase (case-insensitive)', () => {
      expect(getCurrencyMinorUnits('jpy')).toBe(0);
      expect(getCurrencyMinorUnits('krw')).toBe(0);
      expect(getCurrencyMinorUnits('vnd')).toBe(0);
      expect(getCurrencyMinorUnits('clp')).toBe(0);
      expect(getCurrencyMinorUnits('bhd')).toBe(3);
      expect(getCurrencyMinorUnits('jod')).toBe(3);
      expect(getCurrencyMinorUnits('kwd')).toBe(3);
      expect(getCurrencyMinorUnits('omr')).toBe(3);
      expect(getCurrencyMinorUnits('tnd')).toBe(3);
      expect(getCurrencyMinorUnits('rub')).toBe(2);
      expect(getCurrencyMinorUnits('usd')).toBe(2);
      expect(getCurrencyMinorUnits('eur')).toBe(2);
      expect(getCurrencyMinorUnits('Jpy')).toBe(0);
      expect(getCurrencyMinorUnits('Bhd')).toBe(3);
    });

    it('defaults to 2 minor units for unlisted / unknown currencies', () => {
      expect(getCurrencyMinorUnits('XYZ')).toBe(2);
      expect(getCurrencyMinorUnits('UNKNOWN')).toBe(2);
      expect(getCurrencyMinorUnits('ABC')).toBe(2);
      expect(getCurrencyMinorUnits('FOO')).toBe(2);
      expect(getCurrencyMinorUnits('bar')).toBe(2);
    });
  });

  describe('getIntlLocale', () => {
    it('returns default locale BCP 47 tag for empty, undefined, or whitespace-only input', () => {
      expect(getIntlLocale()).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale('')).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale('   ')).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale(undefined)).toBe('ru-RU');
    });

    it('returns mapped BCP 47 tags for supported basic locales ru and en', () => {
      expect(getIntlLocale('ru')).toBe('ru-RU');
      expect(getIntlLocale('en')).toBe('en-US');
    });

    it('handles supported locales with refinement and converts underscores to hyphens', () => {
      expect(getIntlLocale('ru-RU')).toBe('ru-RU');
      expect(getIntlLocale('ru_RU')).toBe('ru-RU');
      expect(getIntlLocale('en-US')).toBe('en-US');
      expect(getIntlLocale('en_US')).toBe('en-US');
    });

    it('returns unknown locales as-is with underscores replaced by hyphens', () => {
      expect(getIntlLocale('fr_FR')).toBe('fr-FR');
      expect(getIntlLocale('de_DE')).toBe('de-DE');
      expect(getIntlLocale('es_ES')).toBe('es-ES');
      expect(getIntlLocale('zh_CN')).toBe('zh-CN');
      expect(getIntlLocale('pt-BR')).toBe('pt-BR');
      expect(getIntlLocale('custom_tag')).toBe('custom-tag');
    });
  });
});
