/**
 * FND-WRK-17: Заготовка доменного модуля Tasks (Куча А, удалять запрещено).
 * Доменная область: Task management, assignment, priorities, deadlines.
 * Задача плана: Раздел 5 (Модуль поручений и задач сотрудников), С-6 (Достижимость модульных маршрутов и прав на задачи).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (канбан-доска задач, виджет поручений в карточке контакта/заказа);
 * - Доменного слоя: сущность задачи (Task), приоритеты, дедлайны, модель назначения исполнителей;
 * - Машины состояний жизненного цикла задачи (open, in_progress, completed, cancelled);
 * - Инфраструктуры: таблицы базы данных с префиксом tasks_ и политиками RLS;
 * - HTTP/RPC контроллеров и подписок на события.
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

export function getModuleDescriptor(): ModuleStubDescriptor {
  throw new Error('Not implemented: FND-WRK-17 stub');
}
