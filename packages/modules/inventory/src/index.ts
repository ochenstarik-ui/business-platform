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
