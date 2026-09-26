import React from 'react';
import { formatValueDateTime } from '../value/formatters.js';
import { toIsoInstant } from '../value/iso-string.js';
import type { DateTimeValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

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
  const isoString = toIsoInstant(value);
  const classes = ['krona-datetime-value', className].filter(Boolean).join(' ');

  return (
    <time dateTime={isoString} className={classes} {...rest}>
      {formatted}
    </time>
  );
}
