/**
 * Platform Block Contract — сводка по паспорту модуля до установки.
 *
 * Отличие от ModuleCatalogEntry (catalog-entry.ts): склад показывает
 * модуль внешнему взгляду и прячет apiPrefix, а отказ проверки сворачивает
 * в invalid_manifest. Сводка нужна автору модуля: она показывает
 * приставку маршрутов, настраиваемые сущности и возвращает отказ
 * validateBlockManifest как есть — с полем и поводом.
 */

import { err, ok, type Result, type ValidationError } from '@krona/core';
import { validateBlockManifest } from './validate-manifest.js';

export interface ManifestReport {
  readonly moduleId: string;
  readonly name: string;
  /** Версия как объявлена; пустая строка, если не объявлена. */
  readonly version: string;
  /** Приставка маршрутов как объявлена; пустая строка, если не объявлена. */
  readonly apiPrefix: string;
  readonly permissionCount: number;
  readonly entityCount: number;
  readonly dependencyCount: number;
  /** Настраиваемые сущности — по возрастанию. */
  readonly configurableEntities: readonly string[];
  /** Истина, когда паспорт годен и объявлен хотя бы один вид сущности. */
  readonly ready: boolean;
}

/** Own-property only (prototype-safe). */
function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Строит сводку по неизвестному значению паспорта.
 * Проверка — только через validateBlockManifest; её отказ возвращается без изменений.
 */
export function buildManifestReport(input: unknown): Result<ManifestReport, ValidationError> {
  const validated = validateBlockManifest(input);
  if (!validated.ok) {
    return err(validated.error);
  }

  const manifest = validated.value;
  const raw = manifest as unknown as Record<string, unknown>;

  const version = hasOwn(raw, 'version') && typeof raw.version === 'string' ? raw.version : '';
  const apiPrefix =
    hasOwn(raw, 'apiPrefix') && typeof raw.apiPrefix === 'string' ? raw.apiPrefix : '';
  const configurableEntities =
    hasOwn(raw, 'configurableEntities') && Array.isArray(raw.configurableEntities)
      ? [...(raw.configurableEntities as string[])].sort()
      : [];

  const entityCount = manifest.entities.length;

  const report: ManifestReport = {
    moduleId: manifest.id,
    name: manifest.name,
    version,
    apiPrefix,
    permissionCount: manifest.permissions.length,
    entityCount,
    dependencyCount: manifest.dependencies.length,
    configurableEntities: Object.freeze(configurableEntities),
    ready: entityCount > 0,
  };

  return ok(Object.freeze(report));
}
