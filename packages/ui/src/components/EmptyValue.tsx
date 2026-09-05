import React from 'react';
import { t } from '@krona/config/i18n';
import { DEFAULT_EMPTY_PLACEHOLDER } from '../value/formatters.js';
import type { EmptyValueProps } from '../value/types.js';

export function EmptyValue({
  placeholder = DEFAULT_EMPTY_PLACEHOLDER,
  ariaLabel,
  ariaLabelKey,
  className = '',
  ...rest
}: EmptyValueProps): React.JSX.Element {
  const accessibleLabel = ariaLabel || (ariaLabelKey ? t(ariaLabelKey) : t('value.notSpecified'));
  const classes = ['krona-empty-value', className].filter(Boolean).join(' ');

  return (
    <span className={classes} aria-label={accessibleLabel} {...rest}>
      {placeholder}
    </span>
  );
}
