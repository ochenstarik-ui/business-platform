import { err, ok, type Result, ValidationError } from '@krona/core';

export type ModuleState = 'installed' | 'enabled' | 'disabled' | 'failed';

export type ModuleAction = 'enable' | 'disable' | 'fail' | 'recover' | 'uninstall';

export interface LifecycleTransition {
  readonly from: ModuleState;
  readonly action: ModuleAction;
  readonly to: ModuleState;
  /** true, если действие ничего не меняет (уже в целевом состоянии). */
  readonly noop: boolean;
}

const VALID_STATES: readonly ModuleState[] = Object.freeze([
  'installed',
  'enabled',
  'disabled',
  'failed',
]);

const VALID_ACTIONS: readonly ModuleAction[] = Object.freeze([
  'enable',
  'disable',
  'fail',
  'recover',
  'uninstall',
]);

const VALID_STATE_SET = new Set<unknown>(VALID_STATES);
const VALID_ACTION_SET = new Set<unknown>(VALID_ACTIONS);

interface TransitionTarget {
  readonly to: ModuleState;
  readonly noop: boolean;
}

const TRANSITIONS: Readonly<Record<ModuleState, Readonly<Partial<Record<ModuleAction, TransitionTarget>>>>> = Object.freeze({
  installed: Object.freeze({
    enable: Object.freeze({ to: 'enabled', noop: false }),
    fail: Object.freeze({ to: 'failed', noop: false }),
  }),
  enabled: Object.freeze({
    enable: Object.freeze({ to: 'enabled', noop: true }),
    disable: Object.freeze({ to: 'disabled', noop: false }),
    fail: Object.freeze({ to: 'failed', noop: false }),
  }),
  disabled: Object.freeze({
    enable: Object.freeze({ to: 'enabled', noop: false }),
    disable: Object.freeze({ to: 'disabled', noop: true }),
    fail: Object.freeze({ to: 'failed', noop: false }),
    uninstall: Object.freeze({ to: 'installed', noop: false }),
  }),
  failed: Object.freeze({
    fail: Object.freeze({ to: 'failed', noop: true }),
    recover: Object.freeze({ to: 'disabled', noop: false }),
    uninstall: Object.freeze({ to: 'installed', noop: false }),
  }),
});

export function applyModuleLifecycleTransition(
  current: unknown,
  action: unknown,
): Result<LifecycleTransition, ValidationError> {
  if (!VALID_STATE_SET.has(current)) {
    return err(new ValidationError(Object.freeze({ field: 'current', reason: 'invalid_state' })));
  }

  if (!VALID_ACTION_SET.has(action)) {
    return err(new ValidationError(Object.freeze({ field: 'action', reason: 'invalid_action' })));
  }

  const validState = current as ModuleState;
  const validAction = action as ModuleAction;

  const target = TRANSITIONS[validState]?.[validAction];
  if (!target) {
    return err(new ValidationError(Object.freeze({ field: 'action', reason: 'transition_not_allowed' })));
  }

  return ok(
    Object.freeze({
      from: validState,
      action: validAction,
      to: target.to,
      noop: target.noop,
    }),
  );
}
