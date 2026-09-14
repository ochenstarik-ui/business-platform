import { type Result, ValidationError } from '@krona/core';
import { type UiExtensionIndex, type SlotContribution } from './ui-extensions.js';

export interface ResolvedSlot {
  readonly slot: string;
  /** Вклады модулей, доступных вызывающему. Порядок — как в указателе. */
  readonly contributions: readonly SlotContribution[];
  /** Сколько вкладов отброшено по доступу. Число, без имён. */
  readonly hiddenCount: number;
}

export function resolveSlotContributions(
  index: UiExtensionIndex,
  slot: unknown,
  allowedModuleIds: readonly string[],
): Result<ResolvedSlot, ValidationError> {
  void index;
  void slot;
  void allowedModuleIds;
  throw new Error('не реализовано');
}
