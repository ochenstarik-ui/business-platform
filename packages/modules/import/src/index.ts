/**
 * FND-WRK-17: Заготовка доменного модуля Import (Куча А, удалять запрещено).
 * Доменная область: Batch CSV import, validation, field mapping, and job tracking.
 * Задача плана: Раздел 7 / Куча А (Ввоз и вывоз данных: пакетный импорт), С-10 (Массовая загрузка сущностей и справочников).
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
export const IMPORT_MODULE_NAME = 'import';

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const IMPORT_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: IMPORT_MODULE_NAME,
  name: 'Import',
  domain: 'Batch CSV import, validation, field mapping, and job tracking',
  planTask: 'Раздел 7 (Куча А), С-10',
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
  return IMPORT_MODULE_DESCRIPTOR;
}
