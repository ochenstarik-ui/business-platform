import type { Page } from '@krona/contracts';
import type { ListOrdersParams, OrderDto, OrdersServiceInterface } from './types.js';

export interface OrdersApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
  mockOrders?: OrderDto[] | undefined;
}

export class OrdersApiClient implements OrdersServiceInterface {
  constructor(_options: OrdersApiClientOptions = {}) {}

  async listOrders(_params: ListOrdersParams = {}): Promise<Page<OrderDto>> {
    throw new Error('Not implemented');
  }

  async getOrder(_id: string): Promise<OrderDto | null> {
    throw new Error('Not implemented');
  }
}
