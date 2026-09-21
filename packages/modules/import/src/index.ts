/**
 * FND-WRK-17: Заготовка доменного модуля Import (Куча А, удалять запрещено).
 * Доменная область: Batch CSV import, validation, field mapping, and job tracking.
 * Задача плана: Раздел 7 / Куча А (Ввоз и вывоз данных: пакетный импорт), С-10 (Массовая загрузка сущностей и справочников).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (визуальный мастер загрузки CSV/Excel, экран маппинга колонок, прогресс-бар);
 * - Доменного слоя: парсинг, валидация по схемам сущностей платформы, журналирование ошибок по строкам;
 * - Фонового воркера асинхронной обработки пачек (import_jobs);
 * - Инфраструктуры: таблицы базы данных с префиксом import_ и политиками RLS;
 * - HTTP/RPC контроллеров для загрузки файлов и опроса статуса заданий.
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

export function getModuleDescriptor(): ModuleStubDescriptor {
  throw new Error('Not implemented: FND-WRK-17 stub');
}
