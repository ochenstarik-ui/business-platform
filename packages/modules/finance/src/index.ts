/**
 * FND-WRK-17: Заготовка доменного модуля Finance (Куча А, удалять запрещено).
 * Доменная область: Account, Payment, FinanceLedger, Cash Flow.
 * Задача плана: Раздел 3 (Деньги: Д-1, Д-2, Д-6, Д-8, Д-9: единый денежный путь на bigint в минорных единицах), Раздел 5 (Финансовый модуль и кассовые операции).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (финансовые отчёты, журнал платежей, карточки счетов);
 * - Доменного слоя: счета учёта (Account), платежи (Payment), финансовый регистр (FinanceLedger), правила двойной записи;
 * - Строгой целочисленности денежных сумм без плавающей точки в базовой и иностранных валютах;
 * - Инфраструктуры: таблицы базы данных с префиксом finance_ и политиками RLS;
 * - HTTP/RPC контроллеров и обработчиков платежных событий.
 */
export const FINANCE_MODULE_NAME = 'finance';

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
