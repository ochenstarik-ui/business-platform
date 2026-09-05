import React from 'react';
import { formatValueDateTime } from '../value/formatters.js';
import type { DateTimeValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

function toIsoString(value: Date | string): string | undefined {
  try {
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? undefined : d.toISOString();
  } catch {
    return undefined;
  }
}

export function DateTimeValue({
  value,
  timeZone,
  locale,
  options,
  placeholder,
  className = '',
  ...rest
}: DateTimeValueProps): React.JSX.Element {
  if (value === null || value === undefined || value === '') {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const formatted = formatValueDateTime(value, timeZone, options, locale);
  const isoString = toIsoString(value);
  const classes = ['krona-datetime-value', className].filter(Boolean).join(' ');

  return (
    <time dateTime={isoString} className={classes} {...rest}>
      {formatted}
    </time>
  );
}
