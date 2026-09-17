import React from 'react';
import { formatMoneyTransport, DEFAULT_EMPTY_PLACEHOLDER } from '../value/formatters.js';
import type { MoneyErrorHandler } from '../value/formatters.js';
import type { MoneyValueProps as BaseMoneyValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

export interface MoneyValueProps extends Omit<BaseMoneyValueProps, 'onError'> {
  onError?: MoneyErrorHandler | undefined;
  onInvalid?: MoneyErrorHandler | undefined;
  onInvalidAmount?: MoneyErrorHandler | undefined;
}

export function MoneyValue({
  value,
  amountMinor,
  currencyCode,
  locale,
  placeholder,
  className = '',
  onError,
  onInvalid,
  onInvalidAmount,
  ...rest
}: MoneyValueProps): React.JSX.Element {
  const handler = onError ?? onInvalid ?? onInvalidAmount;

  const rawAmount = value?.amount_minor ?? amountMinor;
  const resolvedCurrency = value?.currency_code ?? currencyCode ?? 'RUB';

  if (rawAmount === undefined || rawAmount === null || (typeof rawAmount === 'string' && rawAmount.trim() === '')) {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  let formatted: string;
  try {
    formatted = formatMoneyTransport(
      {
        amount_minor: rawAmount,
        currency_code: resolvedCurrency,
      },
      locale,
      handler,
    );
  } catch (err) {
    if (typeof handler === 'function') {
      handler(err, rawAmount);
    }
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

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
