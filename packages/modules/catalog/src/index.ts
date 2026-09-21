/**
 * FND-WRK-17: Заготовка доменного модуля Catalog (Куча А, удалять запрещено).
 * Доменная область: Product, Variant, Category, Price.
 * Задача плана: С-10 (Справочники, поля и записи через API: каталог товаров, категорий, цен), Раздел 5 (Модульный каталог товаров).
 * Чего не хватает:
 * - Описания модуля (module.json / BlockManifest: id, permissions, dependencies, entities);
 * - Точек расширения UI (навигация по категориям, каталог товаров, выбор номенклатуры в заказе);
 * - Доменного слоя: номенклатура товаров, иерархия категорий, варианты SKU, правила ценообразования;
 * - Валидации цен в целых минорных единицах на базе реестра валют ядра (@krona/core);
 * - Инфраструктуры: таблицы базы данных с префиксом catalog_ и политиками RLS;
 * - HTTP/RPC контроллеров и схем валидации;
 * - Доменных событий (catalog.product.created.v1, catalog.price.changed.v1).
 */
export const CATALOG_MODULE_NAME = 'catalog';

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
