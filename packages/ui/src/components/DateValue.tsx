import React from 'react';
import { formatValueDate } from '../value/formatters.js';
import { toIsoDate } from '../value/iso-string.js';
import type { DateValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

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
  const isoDate = toIsoDate(value);
  const classes = ['krona-date-value', className].filter(Boolean).join(' ');

  return (
    <time dateTime={isoDate} className={classes} {...rest}>
      {formatted}
    </time>
  );
}
