import type { UlidString, RequestContext } from '@business-platform/core';

export interface StockBalance {
  readonly sku: string;
  readonly warehouseId: UlidString;
  readonly onHand: number;
  readonly reserved: number;
}

export class InventoryService {
  getStockBalance(_ctx: RequestContext, sku: string, warehouseId: UlidString): StockBalance {
    return {
      sku,
      warehouseId,
      onHand: 0,
      reserved: 0,
    };
  }
}
