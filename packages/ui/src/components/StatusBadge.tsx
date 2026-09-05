import React from 'react';
import { localizeStatus } from '@krona/config/i18n';
import { getStatusVariant } from '../value/formatters.js';
import type { StatusBadgeProps } from '../value/types.js';
import { Badge } from './Badge.js';
import { EmptyValue } from './EmptyValue.js';

export function StatusBadge({
  status,
  domain,
  label,
  variant,
  placeholder,
  className = '',
  ...rest
}: StatusBadgeProps): React.JSX.Element {
  if (status === null || status === undefined || status === '') {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const translatedLabel = label || localizeStatus(status, domain ? { domain } : undefined);
  const resolvedVariant = variant || getStatusVariant(status);
  const classes = ['krona-status-badge', className].filter(Boolean).join(' ');

  return (
    <Badge variant={resolvedVariant} className={classes} {...rest}>
      {translatedLabel}
    </Badge>
  );
}
