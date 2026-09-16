/**
 * Login step machine: manages transitions and validity of multi-step login.
 * FND-CORE-31
 */

import { ValidationError } from './errors.js';
import type { MfaRequirement } from './mfa-requirement.js';
import { err, ok, type Result } from './result.js';
import {
  canFire,
  fireTransition,
  isTerminal,
  type StateMachine,
  type TransitionEffect,
  type TransitionOutcome,
} from './state-machine.js';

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

const VALID_STATES = Object.freeze(
  new Set<LoginFlowState>([
    'awaiting_password',
    'awaiting_mfa',
    'awaiting_enrollment',
    'authenticated',
    'failed',
    'expired',
  ]),
);

const TERMINAL_STATES = Object.freeze(
  new Set<LoginFlowState>(['authenticated', 'failed', 'expired']),
);

const VALID_EVENTS = Object.freeze(
  new Set<LoginFlowEvent>([
    'password_accepted',
    'password_rejected',
    'mfa_accepted',
    'mfa_rejected',
    'enrollment_completed',
    'expire',
  ]),
);

type CompiledTransition<S extends string, E extends string, C> = {
  readonly from: S;
  readonly to: S;
  readonly event: E;
  readonly guard: ((ctx: C) => boolean) | undefined;
  readonly effects: readonly TransitionEffect[];
};

function transitionKey(from: string, event: string): string {
  return `${from}\0${event}`;
}

function buildLoginFlowMachine(): StateMachine<LoginFlowState, LoginFlowEvent, LoginFlowContext> {
  const transitions = new Map<
    string,
    CompiledTransition<LoginFlowState, LoginFlowEvent, LoginFlowContext>
  >();

  const addEdge = (from: LoginFlowState, event: LoginFlowEvent, to: LoginFlowState): void => {
    transitions.set(transitionKey(from, event), {
      from,
      to,
      event,
      guard: undefined,
      effects: Object.freeze([]),
    });
  };

  addEdge('awaiting_password', 'password_accepted', 'authenticated');
  addEdge('awaiting_password', 'password_rejected', 'failed');
  addEdge('awaiting_password', 'expire', 'expired');

  addEdge('awaiting_mfa', 'mfa_accepted', 'authenticated');
  addEdge('awaiting_mfa', 'mfa_rejected', 'failed');
  addEdge('awaiting_mfa', 'expire', 'expired');

  addEdge('awaiting_enrollment', 'enrollment_completed', 'authenticated');
  addEdge('awaiting_enrollment', 'expire', 'expired');

  return Object.freeze({
    states: VALID_STATES,
    initial: 'awaiting_password' as const,
    terminals: TERMINAL_STATES,
    transitions: Object.freeze(transitions),
    events: VALID_EVENTS,
  });
}

export const LOGIN_FLOW_MACHINE: StateMachine<
  LoginFlowState,
  LoginFlowEvent,
  LoginFlowContext
> = buildLoginFlowMachine();

/**
 * Evaluates the next login flow state after password is accepted based on MFA requirement.
 * Отсрочка не пропускает второй фактор совсем: в состоянии grace человек входит без кода, но вызывающий обязан показать напоминание.
 */
export function stateAfterPassword(requirement: MfaRequirement): LoginFlowState {
  if (requirement === null || typeof requirement !== 'object') {
    throw new ValidationError({ field: 'requirement', reason: 'invalid_type' });
  }

  switch (requirement.status) {
    case 'enabled':
      return 'awaiting_mfa';
    case 'enrollment_required':
      return 'awaiting_enrollment';
    case 'optional':
    case 'grace':
      return 'authenticated';
    default:
      throw new ValidationError({ field: 'requirement.status', reason: 'invalid_value' });
  }
}

/**
 * Advances login flow state machine based on input state, event, and context.
 */
export function advanceLoginFlow(input: {
  readonly state: unknown;
  readonly event: unknown;
  readonly context: LoginFlowContext;
}): Result<TransitionOutcome<LoginFlowState, LoginFlowEvent>, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  if (typeof input.state !== 'string' || !VALID_STATES.has(input.state as LoginFlowState)) {
    return err(new ValidationError({ field: 'state', reason: 'invalid_value' }));
  }

  if (typeof input.event !== 'string' || !VALID_EVENTS.has(input.event as LoginFlowEvent)) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_value' }));
  }

  const state = input.state as LoginFlowState;
  const event = input.event as LoginFlowEvent;

  if (isTerminal(LOGIN_FLOW_MACHINE, state) || !canFire(LOGIN_FLOW_MACHINE, state, event)) {
    return err(new ValidationError({ field: 'event', reason: 'not_allowed' }));
  }

  if (state === 'awaiting_password' && event === 'password_accepted') {
    if (
      input.context === null ||
      typeof input.context !== 'object' ||
      typeof input.context.requirement !== 'string'
    ) {
      return err(new ValidationError({ field: 'context.requirement', reason: 'invalid_type' }));
    }

    let nextState: LoginFlowState;
    try {
      nextState = stateAfterPassword({
        status: input.context.requirement,
      } as MfaRequirement);
    } catch (e) {
      if (e instanceof ValidationError) {
        return err(e);
      }
      throw e;
    }

    return Object.freeze(
      ok(
        Object.freeze({
          from: state,
          to: nextState,
          event,
          effects: Object.freeze([]),
        }),
      ),
    );
  }

  const outcome = fireTransition(LOGIN_FLOW_MACHINE, state, event, input.context);
  if (!outcome.ok) {
    return err(new ValidationError({ field: 'event', reason: 'not_allowed' }));
  }

  return Object.freeze(
    ok(
      Object.freeze({
        from: outcome.value.from,
        to: outcome.value.to,
        event: outcome.value.event,
        effects: Object.freeze([...outcome.value.effects]),
      }),
    ),
  );
}

/**
 * Checks whether login flow has expired given startedAt and now timestamps.
 */
export function isLoginFlowExpired(input: {
  readonly startedAt: Date;
  readonly now: Date;
}): Result<boolean, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }

  if (!(input.startedAt instanceof Date) || Number.isNaN(input.startedAt.getTime())) {
    return err(new ValidationError({ field: 'startedAt', reason: 'invalid_type' }));
  }

  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const elapsedMs = input.now.getTime() - input.startedAt.getTime();
  return Object.freeze(ok(elapsedMs >= LOGIN_FLOW_TTL_MS));
}
