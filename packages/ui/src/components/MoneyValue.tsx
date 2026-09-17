import React from 'react';
import { formatMoneyTransport, isValidMoneyValue } from '../value/formatters.js';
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
  if (handler !== undefined) {
    throw new Error('not implemented: money error handler in MoneyValue');
  }

  const rawAmount = value?.amount_minor ?? amountMinor;
  const resolvedCurrency = value?.currency_code ?? currencyCode ?? 'RUB';

  if (rawAmount === undefined || rawAmount === null || (typeof rawAmount === 'string' && rawAmount.trim() === '')) {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  if (!isValidMoneyValue(rawAmount)) {
    throw new Error('not implemented: corrupted money in MoneyValue');
  }

  const formatted = formatMoneyTransport(
    {
      amount_minor: rawAmount as string | bigint | number,
      currency_code: resolvedCurrency,
    },
    locale,
  );

  const classes = ['krona-money-value', className].filter(Boolean).join(' ');

  return (
    <span className={classes} {...rest}>
      {formatted}
    </span>
  );
}
