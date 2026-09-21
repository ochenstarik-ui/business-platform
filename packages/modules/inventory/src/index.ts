/**
 * FND-WRK-17: Заготовка доменного модуля Inventory (Куча А, удалять запрещено).
 * Доменная область: StockLedger, ReservationLedger, Receipts, Shipments, Returns.
 * Задача плана: Раздел 5 (Складской учёт остатков и движений номенклатуры), С-4 (Доставка событий модулю: реакция на подтверждение/отмену заказа).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (остатки на складах, ордера прихода/расхода, резервы);
 * - Доменного слоя: складские регистры (StockLedger, ReservationLedger), списание и резервирование;
 * - Неизменяемых (append-only) регистров с защитой REVOKE UPDATE, DELETE на уровне БД;
 * - Инфраструктуры: таблицы базы данных с префиксом inventory_ и политиками RLS;
 * - Обработчиков входящих событий заказов (commerce.order.confirmed, commerce.order.cancelled);
 * - HTTP/RPC контроллеров для проверки доступности и списания остатков.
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

export function getModuleDescriptor(): ModuleStubDescriptor {
  throw new Error('Not implemented: FND-WRK-17 stub');
}
