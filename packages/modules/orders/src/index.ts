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
