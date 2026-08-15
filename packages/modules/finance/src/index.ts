import type { UlidString, Money } from '@business-platform/core';

export interface Account {
  readonly id: UlidString;
  readonly tenantId: UlidString;
  readonly name: string;
  readonly currency: string;
  readonly balance: Money;
}

export class FinanceService {
  findAccountById(_id: UlidString): Account | null {
    return null;
  }
}
