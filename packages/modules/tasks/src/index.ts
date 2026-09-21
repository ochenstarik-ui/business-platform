/**
 * FND-WRK-17: Заготовка доменного модуля Tasks (Куча А, удалять запрещено).
 * Доменная область: Task management, assignment, priorities, deadlines.
 * Задача плана: Раздел 5 (Модуль поручений и задач сотрудников), С-6 (Достижимость модульных маршрутов и прав на задачи).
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
export const TASKS_MODULE_NAME = 'tasks';

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const TASKS_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: TASKS_MODULE_NAME,
  name: 'Tasks',
  domain: 'Task management, assignment, priorities, deadlines',
  planTask: 'Раздел 5, С-6',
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
  return TASKS_MODULE_DESCRIPTOR;
}
