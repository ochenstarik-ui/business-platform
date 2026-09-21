/**
 * FND-WRK-17: Заготовка доменного модуля Orders (Куча А, удалять запрещено).
 * Доменная область: Order, OrderItem, order state machine.
 * Задача плана: С-11 (Заказы на стороне сервера: вынос из монолитного apps/api в packages/modules/orders по PILOT-1-CODEBASE-LAYOUT §3), К-1 (Сведение договора заказов).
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
export const ORDERS_MODULE_NAME = 'orders';

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const ORDERS_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: ORDERS_MODULE_NAME,
  name: 'Orders',
  domain: 'Order, OrderItem, order state machine',
  planTask: 'С-11, К-1',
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
  return ORDERS_MODULE_DESCRIPTOR;
}
