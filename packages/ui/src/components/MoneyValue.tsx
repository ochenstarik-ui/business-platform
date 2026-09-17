import React from 'react';
import { formatMoneyTransport, DEFAULT_EMPTY_PLACEHOLDER } from '../value/formatters.js';
import type { MoneyErrorHandler } from '../value/formatters.js';
import type { MoneyValueProps as BaseMoneyValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

export interface MoneyValueProps extends BaseMoneyValueProps {
  onError?: MoneyErrorHandler | undefined;
}

export function MoneyValue({
  value,
  amountMinor,
  currencyCode,
  locale,
  placeholder,
  className = '',
  onError,
  ...rest
}: MoneyValueProps): React.JSX.Element {
  if (onError !== undefined) {
    throw new Error('not implemented: onError in MoneyValue');
  }

  const rawAmount = value?.amount_minor ?? amountMinor;
  const resolvedCurrency = value?.currency_code ?? currencyCode ?? 'RUB';

  if (rawAmount === undefined || rawAmount === null || (typeof rawAmount === 'string' && rawAmount.trim() === '')) {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const formatted = formatMoneyTransport(
    {
      amount_minor: rawAmount,
      currency_code: resolvedCurrency,
    },
    {
      locale,
      onError,
    },
  );

  if (formatted === DEFAULT_EMPTY_PLACEHOLDER) {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const classes = ['krona-money-value', className].filter(Boolean).join(' ');

  return (
    <span className={classes} {...rest}>
      {formatted}
    </span>
  );
}
