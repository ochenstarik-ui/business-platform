import React from 'react';
import { formatMoneyTransport } from '../value/formatters.js';
import type { MoneyValueProps } from '../value/types.js';
import { EmptyValue } from './EmptyValue.js';

export function MoneyValue({
  value,
  amountMinor,
  currencyCode,
  locale,
  placeholder,
  className = '',
  ...rest
}: MoneyValueProps): React.JSX.Element {
  const resolvedAmount = value?.amount_minor ?? (amountMinor !== undefined && amountMinor !== null ? String(amountMinor) : undefined);
  const resolvedCurrency = value?.currency_code ?? currencyCode ?? 'RUB';

  if (resolvedAmount === undefined || resolvedAmount.trim() === '') {
    return <>{placeholder ?? <EmptyValue className={className} />}</>;
  }

  const formatted = formatMoneyTransport(
    {
      amount_minor: resolvedAmount,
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
