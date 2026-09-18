import type { MoneyTransport, Page } from '@krona/contracts';

export interface OrderItemDto {
  id: string;
  name: string;
  quantity: number | string | bigint;
  priceMinor: string;
  totalMinor: string;
}

export interface OrderDto {
  id: string;
  orderNumber: string;
  customerName: string;
  date: string;
  status: string;
  amount: MoneyTransport;
  items: OrderItemDto[];
  fulfillment?: string | undefined;
  createdAt?: string | undefined;
}

export interface ListOrdersParams {
  limit?: number | undefined;
  query?: string | undefined;
  status?: string | undefined;
  cursor?: string | null | undefined;
  sort?: string | undefined;
  direction?: ('asc' | 'desc') | undefined;
}

export interface OrdersServiceInterface {
  listOrders(params?: ListOrdersParams): Promise<Page<OrderDto> | OrderDto[]>;
  getOrder(id: string): Promise<OrderDto | null>;
}

export type OrderSortField = 'orderNumber' | 'customerName' | 'date' | 'status' | 'amount';

export function calculateOrderTotalMinor(items: readonly OrderItemDto[]): string {
  let total = 0n;
  for (const item of items) {
    if (item.totalMinor !== undefined && item.totalMinor !== null && item.totalMinor !== '') {
      total += BigInt(item.totalMinor);
    } else if (item.priceMinor !== undefined && item.quantity !== undefined) {
      total += BigInt(item.priceMinor) * BigInt(item.quantity.toString());
    }
  }
  return total.toString();
}
