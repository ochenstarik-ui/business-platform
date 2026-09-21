/**
 * FND-WRK-17: Заготовка доменного модуля CRM (Куча А, удалять запрещено).
 * Доменная область: Contacts, Companies, Deals, Pipelines.
 * Задача плана: С-9 (Контакты и компании: вынос доменного контекста в модуль по PILOT-1-CODEBASE-LAYOUT §2-§3), Раздел 5 (Доменные модули).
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
export const CRM_MODULE_NAME = 'crm';

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const CRM_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: CRM_MODULE_NAME,
  name: 'CRM',
  domain: 'Contacts, Companies, Deals, Pipelines',
  planTask: 'С-9, Раздел 5',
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
  return CRM_MODULE_DESCRIPTOR;
}
