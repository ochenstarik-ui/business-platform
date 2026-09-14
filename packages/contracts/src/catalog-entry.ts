/**
 * Platform Block Contract — Module catalog entry projection for control-center.
 */

import { type Result, ValidationError } from '@krona/core';

export interface ModuleCatalogEntry {
  readonly moduleId: string;
  readonly name: string;
  /** Версия как объявлена; пустая строка, если не объявлена. */
  readonly version: string;
  /** Права, которые модуль запрашивает — по возрастанию. Имена видны намеренно. */
  readonly requestedPermissions: readonly string[];
  readonly entityCount: number;
  readonly emittedEventCount: number;
  readonly consumedEventCount: number;
  readonly uiSlotCount: number;
  /** true, если у модуля есть настройки (схема или путь к ней). */
  readonly configurable: boolean;
  /** Идентификаторы модулей, без которых он не работает — по возрастанию. */
  readonly requiredModuleIds: readonly string[];
}

export function buildModuleCatalogEntry(
  manifest: unknown,
): Result<ModuleCatalogEntry, ValidationError> {
  void manifest;
  throw new Error('не реализовано');
}
