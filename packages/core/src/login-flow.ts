/**
 * Login step machine: manages transitions and validity of multi-step login.
 * FND-CORE-31
 */

import { ValidationError } from './errors.js';
import type { MfaRequirement } from './mfa-requirement.js';
import type { Result } from './result.js';
import type { StateMachine, TransitionOutcome } from './state-machine.js';

export const LOGIN_FLOW_TTL_MS = 10 * 60 * 1000;

export type LoginFlowState =
  | 'awaiting_password'
  | 'awaiting_mfa'
  | 'awaiting_enrollment'
  | 'authenticated'
  | 'failed'
  | 'expired';

export type LoginFlowEvent =
  | 'password_accepted'
  | 'password_rejected'
  | 'mfa_accepted'
  | 'mfa_rejected'
  | 'enrollment_completed'
  | 'expire';

export type LoginFlowContext = Readonly<{ requirement: MfaRequirement['status'] }>;

export const LOGIN_FLOW_MACHINE: StateMachine<LoginFlowState, LoginFlowEvent, LoginFlowContext> = {
  get states(): never {
    throw new Error('не реализовано');
  },
  get initial(): never {
    throw new Error('не реализовано');
  },
  get terminals(): never {
    throw new Error('не реализовано');
  },
  get transitions(): never {
    throw new Error('не реализовано');
  },
  get events(): never {
    throw new Error('не реализовано');
  },
};

/**
 * Evaluates the next login flow state after password is accepted based on MFA requirement.
 * Отсрочка не пропускает второй фактор совсем: в состоянии grace человек входит без кода, но вызывающий обязан показать напоминание.
 */
export function stateAfterPassword(_requirement: MfaRequirement): LoginFlowState {
  throw new Error('не реализовано');
}

/**
 * Advances login flow state machine based on input state, event, and context.
 */
export function advanceLoginFlow(_input: {
  readonly state: unknown;
  readonly event: unknown;
  readonly context: LoginFlowContext;
}): Result<TransitionOutcome<LoginFlowState, LoginFlowEvent>, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Checks whether login flow has expired given startedAt and now timestamps.
 */
export function isLoginFlowExpired(_input: {
  readonly startedAt: Date;
  readonly now: Date;
}): Result<boolean, ValidationError> {
  throw new Error('не реализовано');
}
