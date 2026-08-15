import type { UlidString, Money } from '@business-platform/core';

export type OrderStatus = 'draft' | 'confirmed' | 'paid' | 'fulfillment' | 'delivered' | 'cancelled' | 'returned';

export interface Order {
  readonly id: UlidString;
  readonly tenantId: UlidString;
  readonly customerId: UlidString;
  readonly status: OrderStatus;
  readonly totalAmount: Money;
}

export class OrderService {
  findOrderById(_id: UlidString): Order | null {
    return null;
  }
}
