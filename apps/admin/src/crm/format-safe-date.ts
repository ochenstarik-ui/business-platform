import { formatDate, i18n } from '@krona/config/i18n';

export function formatSafeDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  const locale = i18n.language?.startsWith('en') ? 'en' : 'ru';
  return formatDate(date, { timeZone: 'UTC' }, locale);
}
