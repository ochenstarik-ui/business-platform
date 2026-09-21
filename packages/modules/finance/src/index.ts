/**
 * FND-WRK-17: Заготовка доменного модуля Finance (Куча А, удалять запрещено).
 * Доменная область: Account, Payment, FinanceLedger, Cash Flow.
 * Задача плана: Раздел 3 (Деньги: Д-1, Д-2, Д-6, Д-8, Д-9: единый денежный путь на bigint в минорных единицах), Раздел 5 (Финансовый модуль и кассовые операции).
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
export const FINANCE_MODULE_NAME = 'finance';
