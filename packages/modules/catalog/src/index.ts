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

export interface ModuleStubDescriptor {
  readonly id: string;
  readonly name: string;
  readonly domain: string;
  readonly planTask: string;
  readonly missing: readonly string[];
  readonly status: 'stub';
}

export const CATALOG_MODULE_DESCRIPTOR: ModuleStubDescriptor = Object.freeze({
  id: CATALOG_MODULE_NAME,
  name: 'Catalog',
  domain: 'Product, Variant, Category, Price',
  planTask: 'С-10, Раздел 5',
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
  return CATALOG_MODULE_DESCRIPTOR;
}
