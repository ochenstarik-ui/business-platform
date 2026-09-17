import type React from 'react';
import type { MoneyTransport } from '@krona/core';
import type { FormatDateOptions } from '@krona/config/i18n';
import type { BadgeVariant } from '../components/Badge.js';
import type { MoneyErrorHandler } from './formatters.js';

export interface EmptyValueProps extends React.HTMLAttributes<HTMLSpanElement> {
  placeholder?: string | undefined;
  ariaLabel?: string | undefined;
  ariaLabelKey?: string | undefined;
}

export interface MoneyValueProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** MoneyTransport shape from @krona/core ({ amount_minor: string, currency_code: string }) */
  value?: MoneyTransport | null | undefined;
  /** Explicit amount in minor units as decimal string or bigint */
  amountMinor?: string | bigint | null | undefined;
  /** ISO 4217 alphabetic currency code (e.g. 'RUB', 'USD', 'EUR') */
  currencyCode?: string | undefined;
  /** BCP 47 language tag (defaults to current active locale) */
  locale?: string | undefined;
  /** Custom fallback when value is empty or invalid */
  placeholder?: React.ReactNode | undefined;
  /** Callback invoked when money formatting fails */
  onError?: MoneyErrorHandler | undefined;
}

export interface DateValueProps extends React.HTMLAttributes<HTMLTimeElement> {
  value?: Date | string | null | undefined;
  timeZone?: string | undefined;
  locale?: string | undefined;
  options?: FormatDateOptions | undefined;
  placeholder?: React.ReactNode | undefined;
}

export interface DateTimeValueProps extends React.HTMLAttributes<HTMLTimeElement> {
  value?: Date | string | null | undefined;
  timeZone?: string | undefined;
  locale?: string | undefined;
  options?: FormatDateOptions | undefined;
  placeholder?: React.ReactNode | undefined;
}

export interface RelativeTimeProps extends React.HTMLAttributes<HTMLTimeElement> {
  value?: Date | string | null | undefined;
  baseDate?: Date | string | undefined;
  timeZone?: string | undefined;
  locale?: string | undefined;
  unit?: Intl.RelativeTimeFormatUnit | undefined;
  placeholder?: React.ReactNode | undefined;
}

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: string;
  domain?: string | undefined;
  label?: string | undefined;
  variant?: BadgeVariant | undefined;
  placeholder?: React.ReactNode | undefined;
}

export interface DescriptionListItem {
  id?: string | undefined;
  label: React.ReactNode;
  labelKey?: string | undefined;
  value?: React.ReactNode | undefined;
  helperText?: React.ReactNode | undefined;
  span?: number | undefined;
}

export interface DescriptionListProps extends Omit<React.HTMLAttributes<HTMLDListElement>, 'title'> {
  items: DescriptionListItem[];
  columns?: 1 | 2 | 3 | 4 | undefined;
  density?: 'compact' | 'normal' | 'comfortable' | undefined;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
}
