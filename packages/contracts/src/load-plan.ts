/**
 * Platform Block Contract — buildLoadPlan.
 * Partitions manifests into accepted load order and rejected modules.
 */

import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

export interface RejectedModule {
  /** id из манифеста, если его удалось прочитать; иначе '' */
  readonly moduleId: string;
  /** Позиция во входном массиве — чтобы отличить безымянные записи друг от друга. */
  readonly index: number;
  /** 'invalid_manifest' | 'duplicate_module_id' | 'missing_dependency' | 'dependency_cycle' */
  readonly reason: string;
}

export interface LoadPlan {
  /** Идентификаторы модулей в порядке загрузки — только годные. */
  readonly order: readonly string[];
  /** Принятые манифесты, в том же порядке, что и order. */
  readonly modules: readonly BlockManifest[];
  /** Отвергнутые, отсортированы по index по возрастанию. */
  readonly rejected: readonly RejectedModule[];
}

export function buildLoadPlan(rawManifests: unknown): Result<LoadPlan, ValidationError> {
  void rawManifests;
  throw new Error('Not implemented: buildLoadPlan');
}
