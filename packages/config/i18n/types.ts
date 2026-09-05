import type { TFunction } from 'i18next';

export type SupportedLocale = 'ru' | 'en';

export type Namespace =
  | 'common'
  | 'navigation'
  | 'crm'
  | 'settings'
  | 'validation'
  | 'errors'
  | 'updates';

export interface UserProfileLocalePreference {
  locale?: string | null;
  timezone?: string | null;
  date_format?: string | null;
  number_format?: string | null;
}

export interface TenantLocalePreference {
  default_locale?: string | null;
}

export interface LocaleResolutionContext {
  user?: UserProfileLocalePreference | null;
  tenant?: TenantLocalePreference | null;
  browserLocale?: string | null;
  storageLocale?: string | null;
}

export type AmountMinor = bigint | number | string;

export interface FormatDateOptions extends Intl.DateTimeFormatOptions {
  timeZone?: string;
}

export type FormatNumberOptions = Intl.NumberFormatOptions;

export interface FormatCurrencyOptions extends Intl.NumberFormatOptions {
  currencyDisplay?: 'symbol' | 'narrowSymbol' | 'code' | 'name';
}

export interface FormatPercentOptions extends Intl.NumberFormatOptions {
  /**
   * If true (default), the value is assumed to be a decimal fraction where 1 = 100% (e.g. 0.125 -> 12.5%).
   * If false, the value is already in percentage points (e.g. 12.5 -> 12.5%).
   */
  isDecimal?: boolean;
}

export interface LocalizeErrorOptions extends Record<string, unknown> {
  fallback?: string | undefined;
  ns?: Namespace | undefined;
  t?: TFunction | undefined;
}

export interface LocalizeValidationOptions extends Record<string, unknown> {
  field?: string | undefined;
  t?: TFunction | undefined;
}

export interface LocalizeStatusOptions extends Record<string, unknown> {
  domain?: string | undefined;
  t?: TFunction | undefined;
}

export interface LocalizeRoleOptions extends Record<string, unknown> {
  t?: TFunction | undefined;
}
