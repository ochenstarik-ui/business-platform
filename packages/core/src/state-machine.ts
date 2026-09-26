/**
 * Generic finite-state machine: data-driven specs, parse-time validation,
 * guarded transitions, and effect descriptors (caller executes; kernel stays pure).
 * No domain machines here — modules supply their own specs.
 */

import { ConflictError, ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

/** Opaque machine-readable effect the caller should perform (W-18 events, etc.). */
export type TransitionEffect = {
  readonly eventType: string;
  readonly payload?: Readonly<Record<string, unknown>>;
};

/**
 * One allowed edge. `guard` is a pure predicate over caller-supplied context —
 * never global state. Missing/undefined guard = always allowed.
 */
export type TransitionSpec<S extends string, E extends string, C = unknown> = {
  readonly from: S;
  readonly to: S;
  readonly event: E;
  readonly guard?: (ctx: C) => boolean;
  readonly effects?: readonly TransitionEffect[];
};

/** Declarative machine description (plain data + optional guard fns). */
export type StateMachineSpec<S extends string, E extends string, C = unknown> = {
  readonly states: readonly S[];
  readonly initial: S;
  readonly terminals: readonly S[];
  readonly transitions: readonly TransitionSpec<S, E, C>[];
};

export type TransitionOutcome<S extends string, E extends string> = {
  readonly from: S;
  readonly to: S;
  readonly event: E;
  readonly effects: readonly TransitionEffect[];
};

type CompiledTransition<S extends string, E extends string, C> = {
  readonly from: S;
  readonly to: S;
  readonly event: E;
  readonly guard: ((ctx: C) => boolean) | undefined;
  readonly effects: readonly TransitionEffect[];
};

/**
 * Validated machine. Construct only via `defineStateMachine`.
 * Transitions keyed by `${from}\0${event}` — at most one edge per (from, event).
 */
export type StateMachine<S extends string, E extends string, C = unknown> = {
  readonly states: ReadonlySet<S>;
  readonly initial: S;
  readonly terminals: ReadonlySet<S>;
  readonly transitions: ReadonlyMap<string, CompiledTransition<S, E, C>>;
  /** All events declared on any edge (for introspection / typing helpers). */
  readonly events: ReadonlySet<E>;
};

export function transitionKey(from: string, event: string): string {
  void from;
  void event;
  throw new Error('не реализовано');
}

function asStringList(values: readonly string[], field: string): Result<readonly string[], ValidationError> {
  if (!Array.isArray(values) || values.length === 0) {
    return err(new ValidationError({ field, reason: 'empty_states_or_list' }));
  }
  for (const v of values) {
    if (typeof v !== 'string' || v.trim().length === 0) {
      return err(new ValidationError({ field, reason: 'invalid_state_or_event_name', value: v }));
    }
  }
  return ok(values);
}

/**
 * Parse and validate a machine description.
 * Failures are ValidationError (bad spec) — discovered once at define time.
 */
export function defineStateMachine<S extends string, E extends string, C = unknown>(
  spec: StateMachineSpec<S, E, C>,
): Result<StateMachine<S, E, C>, ValidationError> {
  const statesRes = asStringList(spec.states as readonly string[], 'states');
  if (!statesRes.ok) return statesRes;

  const stateSet = new Set<S>(spec.states);
  if (stateSet.size !== spec.states.length) {
    return err(new ValidationError({ field: 'states', reason: 'duplicate_state' }));
  }

  if (!stateSet.has(spec.initial)) {
    return err(
      new ValidationError({
        field: 'initial',
        reason: 'unknown_state',
        state: spec.initial,
      }),
    );
  }

  if (!Array.isArray(spec.terminals)) {
    return err(new ValidationError({ field: 'terminals', reason: 'invalid_terminals' }));
  }
  const terminalSet = new Set<S>();
  for (const t of spec.terminals) {
    if (!stateSet.has(t)) {
      return err(
        new ValidationError({
          field: 'terminals',
          reason: 'unknown_state',
          state: t,
        }),
      );
    }
    if (terminalSet.has(t)) {
      return err(new ValidationError({ field: 'terminals', reason: 'duplicate_terminal', state: t }));
    }
    terminalSet.add(t);
  }

  if (!Array.isArray(spec.transitions)) {
    return err(new ValidationError({ field: 'transitions', reason: 'invalid_transitions' }));
  }

  const compiled = new Map<string, CompiledTransition<S, E, C>>();
  const eventSet = new Set<E>();
  const outgoing = new Map<S, number>();
  for (const s of spec.states) outgoing.set(s, 0);

  for (const edge of spec.transitions) {
    if (!stateSet.has(edge.from)) {
      return err(
        new ValidationError({
          field: 'transitions.from',
          reason: 'unknown_state',
          state: edge.from,
        }),
      );
    }
    if (!stateSet.has(edge.to)) {
      return err(
        new ValidationError({
          field: 'transitions.to',
          reason: 'undeclared_target_state',
          state: edge.to,
          from: edge.from,
          event: edge.event,
        }),
      );
    }
    if (typeof edge.event !== 'string' || edge.event.trim().length === 0) {
      return err(
        new ValidationError({
          field: 'transitions.event',
          reason: 'invalid_event',
          from: edge.from,
        }),
      );
    }
    if (terminalSet.has(edge.from)) {
      return err(
        new ValidationError({
          field: 'transitions',
          reason: 'transition_from_terminal',
          from: edge.from,
          event: edge.event,
          to: edge.to,
        }),
      );
    }

    const key = transitionKey(edge.from, edge.event);
    if (compiled.has(key)) {
      return err(
        new ValidationError({
          field: 'transitions',
          reason: 'duplicate_transition',
          from: edge.from,
          event: edge.event,
        }),
      );
    }

    const effects = edge.effects ?? [];
    for (const effect of effects) {
      if (
        typeof effect !== 'object' ||
        effect === null ||
        typeof effect.eventType !== 'string' ||
        effect.eventType.trim().length === 0
      ) {
        return err(
          new ValidationError({
            field: 'transitions.effects',
            reason: 'invalid_effect',
            from: edge.from,
            event: edge.event,
          }),
        );
      }
    }

    compiled.set(key, {
      from: edge.from,
      to: edge.to,
      event: edge.event,
      guard: edge.guard,
      effects,
    });
    eventSet.add(edge.event);
    outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
  }

  // Reachability from initial (BFS over edges).
  const reachable = new Set<S>();
  const queue: S[] = [spec.initial];
  reachable.add(spec.initial);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const edge of compiled.values()) {
      if (edge.from === cur && !reachable.has(edge.to)) {
        reachable.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  for (const s of spec.states) {
    if (!reachable.has(s)) {
      return err(
        new ValidationError({
          field: 'states',
          reason: 'unreachable_state',
          state: s,
        }),
      );
    }
  }

  // Non-terminals must have at least one exit; terminals already forbid exits.
  for (const s of spec.states) {
    if (terminalSet.has(s)) continue;
    if ((outgoing.get(s) ?? 0) === 0) {
      return err(
        new ValidationError({
          field: 'states',
          reason: 'non_terminal_without_exit',
          state: s,
        }),
      );
    }
  }

  return ok({
    states: stateSet,
    initial: spec.initial,
    terminals: terminalSet,
    transitions: compiled,
    events: eventSet,
  });
}

export function isTerminal<S extends string, E extends string, C>(
  machine: StateMachine<S, E, C>,
  state: S,
): boolean {
  return machine.terminals.has(state);
}

/**
 * Whether `(from, event)` names an edge (ignores guards).
 * Unknown state / event → false (never throws).
 */
export function canFire<S extends string, E extends string, C>(
  machine: StateMachine<S, E, C>,
  from: S,
  event: E,
): boolean {
  if (!machine.states.has(from)) return false;
  if (machine.terminals.has(from)) return false;
  return machine.transitions.has(transitionKey(from, event));
}

/**
 * Events that have an edge from `from` (type helper for call sites that want
 * compile-time narrowing when the machine is built from `as const` specs).
 */
export type EventsFromState<
  Spec extends StateMachineSpec<string, string, unknown>,
  From extends Spec['states'][number],
> = Extract<Spec['transitions'][number], { from: From }>['event'];

/**
 * Apply a transition. Illegal / terminal exits → ConflictError.
 * Failed guard → ConflictError (reason: guard_rejected). Never silent.
 * On success returns next state + effect descriptors (caller runs them).
 */
export function fireTransition<S extends string, E extends string, C>(
  machine: StateMachine<S, E, C>,
  from: S,
  event: E,
  ctx: C,
): Result<TransitionOutcome<S, E>, ConflictError | ValidationError> {
  if (!machine.states.has(from)) {
    return err(
      new ValidationError({
        field: 'state',
        reason: 'unknown_state',
        state: from,
      }),
    );
  }

  if (machine.terminals.has(from)) {
    return err(
      new ConflictError({
        field: 'state',
        reason: 'terminal_state',
        from,
        event,
      }),
    );
  }

  const edge = machine.transitions.get(transitionKey(from, event));
  if (!edge) {
    return err(
      new ConflictError({
        field: 'state',
        reason: 'illegal_transition',
        from,
        event,
      }),
    );
  }

  if (edge.guard !== undefined) {
    let allowed: boolean;
    try {
      allowed = edge.guard(ctx);
    } catch (cause) {
      return err(
        new ValidationError({
          field: 'guard',
          reason: 'guard_threw',
          from,
          event,
          cause: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    }
    if (!allowed) {
      return err(
        new ConflictError({
          field: 'guard',
          reason: 'guard_rejected',
          from,
          event,
          to: edge.to,
        }),
      );
    }
  }

  return ok({
    from: edge.from,
    to: edge.to,
    event: edge.event,
    effects: edge.effects,
  });
}
