import React from 'react';
import { formatValueDate } from '../value/formatters.js';
import type { DateValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

function toIsoString(value: Date | string): string | undefined {
  try {
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? undefined : d.toISOString().split('T')[0];
  } catch {
    return undefined;
  }
}

export function DateValue({
  value,
  timeZone,
  locale,
  options,
  placeholder,
  className = '',
  ...rest
}: DateValueProps): React.JSX.Element {
  if (value === null || value === undefined || value === '') {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const formatted = formatValueDate(value, timeZone, options, locale);
  const isoDate = toIsoString(value);
  const classes = ['krona-date-value', className].filter(Boolean).join(' ');

  return (
    <time dateTime={isoDate} className={classes} {...rest}>
      {formatted}
    </time>
  );
}
