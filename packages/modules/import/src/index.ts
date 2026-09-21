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
