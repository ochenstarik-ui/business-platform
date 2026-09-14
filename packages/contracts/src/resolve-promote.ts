/**
 * Resolves promote route between blocks from PromoteTargetIndex.
 */

import { type Result, ValidationError } from '@krona/core';
import { type PromoteRoute, type PromoteTargetIndex } from './promote-index.js';

export function resolvePromoteRoute(
  sourceModuleId: unknown,
  target: unknown,
  index: PromoteTargetIndex,
): Result<PromoteRoute, ValidationError> {
  void sourceModuleId;
  void target;
  void index;
  throw new Error('не реализовано');
}
