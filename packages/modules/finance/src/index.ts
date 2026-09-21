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

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const FINANCE_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: FINANCE_MODULE_NAME,
  name: 'Finance',
  domain: 'Account, Payment, FinanceLedger, Cash Flow',
  planTask: 'Раздел 3, Раздел 5',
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
  return FINANCE_MODULE_DESCRIPTOR;
}
