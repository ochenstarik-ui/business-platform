import { type Result, ValidationError } from '@krona/core';

export type ModuleState = 'installed' | 'enabled' | 'disabled' | 'failed';

export type ModuleAction = 'enable' | 'disable' | 'fail' | 'recover' | 'uninstall';

export interface LifecycleTransition {
  readonly from: ModuleState;
  readonly action: ModuleAction;
  readonly to: ModuleState;
  /** true, если действие ничего не меняет (уже в целевом состоянии). */
  readonly noop: boolean;
}

export function applyModuleLifecycleTransition(
  _current: unknown,
  _action: unknown,
): Result<LifecycleTransition, ValidationError> {
  throw new Error('не реализовано');
}
