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
