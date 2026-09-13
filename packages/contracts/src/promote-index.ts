/**
 * Cross-block promote target index.
 */

import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest, type PromoteTarget } from './BlockContract.js';

export type { BlockManifest, PromoteTarget };

export interface PromoteRoute {
  readonly sourceModuleId: string;   // кто предлагает перевод
  readonly target: string;           // '<block>.<Entity>'
  readonly targetModuleId: string;   // чей это блок (по короткому имени из target)
  readonly label: string;
  readonly command: string;
}

export interface PromoteTargetIndex {
  /** доступные переводы, по возрастанию: sourceModuleId, затем target */
  readonly routes: readonly PromoteRoute[];
  /** объявленные цели, чей блок не установлен: '<sourceModuleId> -> <target>' */
  readonly unavailable: readonly string[];
}

export function buildPromoteTargetIndex(
  _manifests: unknown,
): Result<PromoteTargetIndex, ValidationError> {
  throw new Error('не реализовано');
}
