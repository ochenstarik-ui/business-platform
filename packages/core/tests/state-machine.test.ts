import { describe, it, expect } from 'vitest';
import {
  defineStateMachine,
  fireTransition,
  canFire,
  isTerminal,
  isOk,
  isErr,
  ConflictError,
  ValidationError,
  type StateMachineSpec,
} from '../src/index';

type OrderCtx = { reserved: boolean };

const orderSpec = {
  states: ['draft', 'reserved', 'shipped', 'cancelled'] as const,
  initial: 'draft' as const,
  terminals: ['shipped', 'cancelled'] as const,
  transitions: [
    {
      from: 'draft' as const,
      to: 'reserved' as const,
      event: 'reserve' as const,
      effects: [{ eventType: 'commerce.order.reserved', payload: { stage: 'reserve' } }],
    },
    {
      from: 'draft' as const,
      to: 'cancelled' as const,
      event: 'cancel' as const,
      effects: [{ eventType: 'commerce.order.cancelled' }],
    },
    {
      from: 'reserved' as const,
      to: 'shipped' as const,
      event: 'ship' as const,
      guard: (ctx: OrderCtx) => ctx.reserved,
      effects: [{ eventType: 'commerce.order.shipped' }],
    },
    {
      from: 'reserved' as const,
      to: 'cancelled' as const,
      event: 'cancel' as const,
    },
  ],
} satisfies StateMachineSpec<'draft' | 'reserved' | 'shipped' | 'cancelled', 'reserve' | 'ship' | 'cancel', OrderCtx>;

describe('defineStateMachine', () => {
  it('accepts a valid machine', () => {
    const m = defineStateMachine(orderSpec);
    expect(isOk(m)).toBe(true);
    if (!m.ok) return;
    expect(m.value.initial).toBe('draft');
    expect(isTerminal(m.value, 'shipped')).toBe(true);
    expect(isTerminal(m.value, 'draft')).toBe(false);
  });

  it('rejects unreachable state', () => {
    const bad = defineStateMachine({
      states: ['a', 'b', 'orphan'],
      initial: 'a',
      terminals: ['b'],
      transitions: [{ from: 'a', to: 'b', event: 'go' }],
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error).toBeInstanceOf(ValidationError);
      expect(bad.error.details?.reason).toBe('unreachable_state');
      expect(bad.error.details?.state).toBe('orphan');
    }
  });

  it('rejects transition to undeclared state', () => {
    const bad = defineStateMachine({
      states: ['a', 'b'],
      initial: 'a',
      terminals: ['b'],
      transitions: [
        // @ts-expect-error intentional undeclared target for runtime check
        { from: 'a', to: 'ghost', event: 'go' },
      ],
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error.details?.reason).toBe('undeclared_target_state');
      expect(bad.error.details?.state).toBe('ghost');
    }
  });

  it('rejects non-terminal without exit', () => {
    const bad = defineStateMachine({
      states: ['a', 'stuck', 'b'],
      initial: 'a',
      terminals: ['b'],
      transitions: [
        { from: 'a', to: 'stuck', event: 'enter' },
        { from: 'a', to: 'b', event: 'done' },
      ],
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error.details?.reason).toBe('non_terminal_without_exit');
      expect(bad.error.details?.state).toBe('stuck');
    }
  });

  it('rejects transition out of a declared terminal', () => {
    const bad = defineStateMachine({
      states: ['a', 'b'],
      initial: 'a',
      terminals: ['b'],
      transitions: [
        { from: 'a', to: 'b', event: 'finish' },
        { from: 'b', to: 'a', event: 'reopen' },
      ],
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error.details?.reason).toBe('transition_from_terminal');
    }
  });

  it('rejects duplicate (from, event)', () => {
    const bad = defineStateMachine({
      states: ['a', 'b', 'c'],
      initial: 'a',
      terminals: ['c'],
      transitions: [
        { from: 'a', to: 'b', event: 'go' },
        { from: 'a', to: 'c', event: 'go' },
        { from: 'b', to: 'c', event: 'end' },
      ],
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) expect(bad.error.details?.reason).toBe('duplicate_transition');
  });

  it('rejects duplicate terminal in terminals list', () => {
    const bad = defineStateMachine({
      states: ['a', 'b', 'c'],
      initial: 'a',
      terminals: ['b', 'c', 'b'],
      transitions: [
        { from: 'a', to: 'b', event: 'go1' },
        { from: 'a', to: 'c', event: 'go2' },
      ],
    });
    expect(isErr(bad)).toBe(true);
    if (bad.ok) throw new Error('expected duplicate_terminal error');
    expect(bad.error).toBeInstanceOf(ValidationError);
    expect(bad.error.details).toEqual({
      field: 'terminals',
      reason: 'duplicate_terminal',
      state: 'b',
    });
  });

  it('rejects duplicate state in states list', () => {
    const bad = defineStateMachine({
      states: ['a', 'b', 'a'],
      initial: 'a',
      terminals: ['b'],
      transitions: [{ from: 'a', to: 'b', event: 'go' }],
    });
    expect(isErr(bad)).toBe(true);
    if (bad.ok) throw new Error('expected duplicate_state error');
    expect(bad.error).toBeInstanceOf(ValidationError);
    expect(bad.error.details).toEqual({
      field: 'states',
      reason: 'duplicate_state',
    });
  });
});

describe('fireTransition', () => {
  const machine = defineStateMachine(orderSpec);
  if (!machine.ok) throw new Error('fixture machine must parse');

  it('allows a legal transition and returns effects (does not execute them)', () => {
    const r = fireTransition(machine.value, 'draft', 'reserve', { reserved: false });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.to).toBe('reserved');
    expect(r.value.effects).toEqual([
      { eventType: 'commerce.order.reserved', payload: { stage: 'reserve' } },
    ]);
  });

  it('rejects an illegal transition with ConflictError', () => {
    const r = fireTransition(machine.value, 'draft', 'ship', { reserved: true });
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ConflictError);
      expect(r.error.details?.reason).toBe('illegal_transition');
    }
  });

  it('rejects when guard fails', () => {
    const r = fireTransition(machine.value, 'reserved', 'ship', { reserved: false });
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ConflictError);
      expect(r.error.details?.reason).toBe('guard_rejected');
    }
  });

  it('allows guarded transition when condition holds', () => {
    const r = fireTransition(machine.value, 'reserved', 'ship', { reserved: true });
    expect(isOk(r)).toBe(true);
    if (r.ok) expect(r.value.to).toBe('shipped');
  });

  it('forbids leaving a terminal state', () => {
    const r = fireTransition(machine.value, 'shipped', 'cancel', { reserved: true });
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ConflictError);
      expect(r.error.details?.reason).toBe('terminal_state');
    }
  });

  it('rejects leaving terminal state with ConflictError and complete details', () => {
    const r = fireTransition(machine.value, 'shipped', 'cancel', { reserved: true });
    expect(isErr(r)).toBe(true);
    if (r.ok) throw new Error('expected fireTransition from terminal state to fail');
    expect(r.error).toBeInstanceOf(ConflictError);
    expect(r.error.details).toEqual({
      field: 'state',
      reason: 'terminal_state',
      from: 'shipped',
      event: 'cancel',
    });
  });

  it('canFire mirrors edge presence without evaluating guards', () => {
    expect(canFire(machine.value, 'draft', 'reserve')).toBe(true);
    expect(canFire(machine.value, 'draft', 'ship')).toBe(false);
    expect(canFire(machine.value, 'shipped', 'cancel')).toBe(false);
    expect(canFire(machine.value, 'reserved', 'ship')).toBe(true);
  });

  it('canFire returns false for terminal state even if transition exists in machine', () => {
    const def = defineStateMachine({
      states: ['active', 'done'],
      initial: 'active',
      terminals: ['done'],
      transitions: [{ from: 'active', to: 'done', event: 'step' }],
    });
    expect(isOk(def)).toBe(true);
    if (!def.ok) throw new Error('expected valid machine');
    const m = def.value;
    (m.transitions as Map<string, unknown>).set('done\0step', {
      from: 'done',
      to: 'active',
      event: 'step',
      guard: undefined,
      effects: [],
    });

    expect(canFire(m, 'done', 'step')).toBe(false);
    expect(canFire(m, 'active', 'step')).toBe(true);
  });
});

describe('isTerminal', () => {
  const machine = defineStateMachine(orderSpec);
  if (!machine.ok) throw new Error('fixture machine must parse');

  it('returns true for terminal, false for ordinary and non-existent state', () => {
    expect(isTerminal(machine.value, 'shipped')).toBe(true);
    expect(isTerminal(machine.value, 'cancelled')).toBe(true);
    expect(isTerminal(machine.value, 'draft')).toBe(false);
    expect(isTerminal(machine.value, 'reserved')).toBe(false);
    // @ts-expect-error intentional undeclared state for runtime check
    expect(isTerminal(machine.value, 'ghost')).toBe(false);
  });
});
