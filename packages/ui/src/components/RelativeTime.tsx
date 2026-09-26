import React from 'react';
import { formatRelativeTime, formatValueDateTime } from '../value/formatters.js';
import { toIsoInstant } from '../value/iso-string.js';
import type { RelativeTimeProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

export function RelativeTime({
  value,
  baseDate,
  timeZone,
  locale,
  placeholder,
  className = '',
  ...rest
}: RelativeTimeProps): React.JSX.Element {
  if (value === null || value === undefined || value === '') {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const relativeText = formatRelativeTime(value, baseDate, locale);
  const fullText = formatValueDateTime(value, timeZone, undefined, locale);
  const isoString = toIsoInstant(value);
  const classes = ['krona-relative-time', className].filter(Boolean).join(' ');

  return (
    <time dateTime={isoString} title={fullText} className={classes} {...rest}>
      {relativeText}
    </time>
  );
}
