/**
 * FND-WRK-17: Заготовка доменного модуля Inventory (Куча А, удалять запрещено).
 * Доменная область: StockLedger, ReservationLedger, Receipts, Shipments, Returns.
 * Задача плана: Раздел 5 (Складской учёт остатков и движений номенклатуры), С-4 (Доставка событий модулю: реакция на подтверждение/отмену заказа).
 * Чего не хватает:
 * - манифест (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - точки расширения UI (UI extension slots);
 * - доменный слой;
 * - машина состояний;
 * - регистры;
 * - миграции/RLS (таблицы и политики);
 * - события;
 * - эндпоинты (HTTP/RPC контроллеры).
 */
export const INVENTORY_MODULE_NAME = 'inventory';

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const INVENTORY_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: INVENTORY_MODULE_NAME,
  name: 'Inventory',
  domain: 'StockLedger, ReservationLedger, Receipts, Shipments, Returns',
  planTask: 'Раздел 5, С-4',
  missing: Object.freeze([
    'manifest (module.json / BlockManifest)',
    'UI extension slots',
    'Domain layer',
    'State machine',
    'Registers',
    'Migrations / RLS',
    'Events',
    'Endpoints (HTTP/RPC controllers)',
  ]),
  status: 'stub' as const,
});

export function getModuleDescriptor(): ModuleStubDescriptor {
  return INVENTORY_MODULE_DESCRIPTOR;
}
