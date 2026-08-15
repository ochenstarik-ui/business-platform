import { createRequestContext, generateUlid } from '@business-platform/core';
import { CrmService } from '@business-platform/module-crm';
import { CatalogService } from '@business-platform/module-catalog';
import { OrderService } from '@business-platform/module-orders';
import { InventoryService } from '@business-platform/module-inventory';
import { FinanceService } from '@business-platform/module-finance';
import { TaskService } from '@business-platform/module-tasks';
import { ImportService } from '@business-platform/module-import';

export function createApiServer() {
  const crm = new CrmService();
  const catalog = new CatalogService();
  const orders = new OrderService();
  const inventory = new InventoryService();
  const finance = new FinanceService();
  const tasks = new TaskService();
  const imports = new ImportService();

  return {
    crm,
    catalog,
    orders,
    inventory,
    finance,
    tasks,
    imports,
    healthCheck() {
      const tenantId = generateUlid();
      const ctx = createRequestContext({
        requestId: 'req_hc',
        tenantId,
        roles: ['admin'],
      });
      return {
        status: 'ok',
        tenantId: ctx.tenantId,
        timestamp: ctx.timestamp,
      };
    },
  };
}

if (process.env.NODE_ENV !== 'test' && process.argv[1]?.endsWith('index.js')) {
  const server = createApiServer();
  console.log('Business Platform API Server ready:', server.healthCheck());
}
