/**
 * FND-WRK-17: Заготовка доменного модуля CRM (Куча А, удалять запрещено).
 * Доменная область: Contacts, Companies, Deals, Pipelines.
 * Задача плана: С-9 (Контакты и компании: вынос доменного контекста в модуль по PILOT-1-CODEBASE-LAYOUT §2-§3), Раздел 5 (Доменные модули).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (UI extension slots для карточек контактов, компаний, сделок);
 * - Доменного слоя: агрегаты сделок (deals), этапов воронок (pipelines), правила валидации;
 * - Слоя приложения: транзакционные сценарии с Unit of Work;
 * - Инфраструктуры: таблицы базы данных с префиксом crm_ и политиками RLS;
 * - HTTP/RPC эндпоинтов и контроллеров для монтирования в платформу;
 * - Доменных событий (crm.deal.created.v1, crm.deal.won.v1).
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

export function getModuleDescriptor(): ModuleStubDescriptor {
  throw new Error('Not implemented: FND-WRK-17 stub');
}
