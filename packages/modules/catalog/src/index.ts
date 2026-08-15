import type { UlidString, Money } from '@business-platform/core';

export interface Product {
  readonly id: UlidString;
  readonly tenantId: UlidString;
  readonly name: string;
  readonly sku: string;
  readonly price: Money;
}

export class CatalogService {
  findProductBySku(_sku: string): Product | null {
    return null;
  }
}
