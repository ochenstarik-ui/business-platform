import { type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';

export interface ModuleRegistryEvent {
  /** 'module.state_changed.v1' */
  readonly type: string;
  readonly moduleId: string;
  readonly from: ModuleState;
  readonly to: ModuleState;
  /** Момент перехода, передаётся вызывающим. */
  readonly occurredAt: string;
  /** Детерминированный ключ идемпотентности для потребителя. */
  readonly idempotencyKey: string;
}

export interface ModuleRegistryEventInput {
  readonly moduleId: string;
  readonly from: ModuleState;
  readonly to: ModuleState;
  readonly occurredAt: string;
}

export function buildModuleRegistryEvent(
  input: unknown,
): Result<ModuleRegistryEvent, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
