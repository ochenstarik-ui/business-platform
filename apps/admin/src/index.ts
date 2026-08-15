import { brandTokens } from '@business-platform/ui';
import { formatMoneyMinor, createMoney } from '@business-platform/core';

export function renderAdminHeader() {
  const balance = createMoney(10000000n, 'RUB');
  return {
    title: 'Business Platform Admin UI',
    theme: brandTokens.colors,
    balance: formatMoneyMinor(balance),
  };
}
