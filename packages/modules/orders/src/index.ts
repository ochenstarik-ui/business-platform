/**
 * FND-WRK-17: Заготовка доменного модуля Orders (Куча А, удалять запрещено).
 * Доменная область: Order, OrderItem, order state machine.
 * Задача плана: С-11 (Заказы на стороне сервера: вынос из монолитного apps/api в packages/modules/orders по PILOT-1-CODEBASE-LAYOUT §3), К-1 (Сведение договора заказов).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (список заказов, карточка заказа, действия над заказом);
 * - Доменного слоя: агрегат Order, строки заказа OrderItem, машина состояний OrderStatusStateMachine;
 * - Публикации транзакционных outbox-событий (commerce.order.created.v1, commerce.order.status_changed.v1);
 * - Инфраструктуры: таблицы базы данных с префиксом orders_ и политиками RLS;
 * - HTTP/RPC контроллеров для API композиции;
 * - Подписки на события оплаты и резервирования склада.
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

export function getModuleDescriptor(): ModuleStubDescriptor {
  throw new Error('Not implemented: FND-WRK-17 stub');
}
