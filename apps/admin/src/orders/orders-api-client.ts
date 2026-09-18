import type { Page, Cursor } from '@krona/contracts';
import { isDemoMode } from '../demo/index.js';
import { DEFAULT_DEMO_ORDERS } from './demo-orders.js';
import type { ListOrdersParams, OrderDto, OrdersServiceInterface } from './types.js';

export interface OrdersApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
  mockOrders?: OrderDto[] | undefined;
}

export class OrdersApiClient implements OrdersServiceInterface {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryOrders: OrderDto[];

  constructor(options: OrdersApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.getAccessToken = options.getAccessToken;
    this.fetchFn =
      options.fetch ??
      (typeof window !== 'undefined' && typeof window.fetch === 'function'
        ? window.fetch.bind(window)
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : () => Promise.reject(new Error('fetch unavailable')));
    this.demo = options.demo;
    this.inMemoryOrders = (options.mockOrders ?? DEFAULT_DEMO_ORDERS).map((o) => ({
      ...o,
      items: o.items ? o.items.map((i) => ({ ...i })) : [],
    }));
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  private async getHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
    return headers;
  }

  async listOrders(params: ListOrdersParams = {}): Promise<Page<OrderDto>> {
    if (this.isDemo()) {
      let items = [...this.inMemoryOrders];

      if (params.query && params.query.trim()) {
        const q = params.query.trim().toLowerCase();
        items = items.filter(
          (o) =>
            o.orderNumber.toLowerCase().includes(q) ||
            o.customerName.toLowerCase().includes(q) ||
            o.id.toLowerCase().includes(q),
        );
      }

      if (params.status && params.status.trim()) {
        const s = params.status.trim().toLowerCase();
        items = items.filter((o) => o.status.toLowerCase() === s);
      }

      if (params.sort) {
        const sortField = params.sort as keyof OrderDto;
        const isDesc = params.direction === 'desc';
        items.sort((a, b) => {
          if (sortField === 'amount') {
            const aMinor = BigInt(a.amount?.amount_minor ?? '0');
            const bMinor = BigInt(b.amount?.amount_minor ?? '0');
            return isDesc
              ? (bMinor > aMinor ? 1 : bMinor < aMinor ? -1 : 0)
              : (aMinor > bMinor ? 1 : aMinor < bMinor ? -1 : 0);
          }
          const valA = String(a[sortField] ?? '');
          const valB = String(b[sortField] ?? '');
          const cmp = valA.localeCompare(valB, undefined, { numeric: true });
          return isDesc ? -cmp : cmp;
        });
      }

      const limit = params.limit ?? 25;
      let startIndex = 0;
      if (params.cursor) {
        const cursorIndex = items.findIndex((o) => o.id === params.cursor);
        if (cursorIndex >= 0) {
          startIndex = cursorIndex + 1;
        } else {
          const parsed = parseInt(String(params.cursor), 10);
          if (!Number.isNaN(parsed) && parsed >= 0) {
            startIndex = parsed;
          }
        }
      }
      const paged = items.slice(startIndex, startIndex + limit);
      const hasMore = startIndex + limit < items.length;
      const lastItem = paged[paged.length - 1];
      const nextCursor = hasMore && lastItem ? (lastItem.id as unknown as Cursor) : null;

      return {
        items: paged,
        nextCursor,
        hasMore,
      };
    }

    const queryParams = new URLSearchParams();
    if (params.limit) queryParams.set('limit', String(params.limit));
    if (params.cursor) queryParams.set('cursor', String(params.cursor));
    if (params.query) queryParams.set('query', params.query);
    if (params.status) queryParams.set('status', params.status);
    if (params.sort) queryParams.set('sort', params.sort);
    if (params.direction) queryParams.set('direction', params.direction);

    const qs = queryParams.toString();
    const url = `${this.baseUrl}/api/v1/orders${qs ? `?${qs}` : ''}`;
    const headers = await this.getHeaders();
    const res = await this.fetchFn(url, { headers });

    if (!res.ok) {
      throw new Error(`Failed to list orders: ${res.status} ${res.statusText}`);
    }

    const data = (await res.json()) as { items: OrderDto[]; nextCursor?: Cursor | null; hasMore?: boolean };
    return {
      items: data.items ?? [],
      nextCursor: data.nextCursor ?? null,
      hasMore: data.hasMore ?? false,
    };
  }

  async getOrder(id: string): Promise<OrderDto | null> {
    if (this.isDemo()) {
      const trimmed = id.trim();
      const found = this.inMemoryOrders.find((o) => o.id === trimmed);
      return found ? { ...found, items: found.items ? found.items.map((i) => ({ ...i })) : [] } : null;
    }

    const url = `${this.baseUrl}/api/v1/orders/${encodeURIComponent(id)}`;
    const headers = await this.getHeaders();
    const res = await this.fetchFn(url, { headers });

    if (res.status === 404) {
      return null;
    }
    if (!res.ok) {
      throw new Error(`Failed to get order: ${res.status} ${res.statusText}`);
    }

    return (await res.json()) as OrderDto;
  }
}
