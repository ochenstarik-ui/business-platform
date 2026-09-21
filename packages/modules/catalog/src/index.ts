/**
 * FND-WRK-17: Заготовка доменного модуля Catalog (Куча А, удалять запрещено).
 * Доменная область: Product, Variant, Category, Price.
 * Задача плана: С-10 (Справочники, поля и записи через API: каталог товаров, категорий, цен), Раздел 5 (Модульный каталог товаров).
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
export const CATALOG_MODULE_NAME = 'catalog';
