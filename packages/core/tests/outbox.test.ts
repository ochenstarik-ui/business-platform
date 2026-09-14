import { describe, it, expect } from 'vitest';
import {
  ConflictError,
  ValidationError,
  generateUlid,
  isOk,
  isErr,
  partitionKey,
  canTransition,
  assertTransition,
  DEFAULT_RETRY_POLICY,
  computeRetryDelayMs,
  createDeliveryRecord,
  beginSending,
  markDelivered,
  failDelivery,
  comparePartitionOrder,
  canDeliverInPartitionOrder,
  assertPartitionDeliveryOrder,
  sortByPartitionOrder,
  requeuePoisoned,
  validateRetryPolicy,
  type DeliveryRecord,
  type DeliveryState,
  type RetryPolicy,
} from '../src/index';

const policy: RetryPolicy = {
  baseDelayMs: 1_000,
  maxDelayMs: 8_000,
  maxAttempts: 4,
  jitterFraction: 0.2,
};

function freshRecord(eventId = generateUlid()): DeliveryRecord {
  const created = createDeliveryRecord({
    id: generateUlid(),
    eventId,
    partitionKey: 'tenant-a/order-1',
  });
  if (!created.ok) throw created.error;
  return created.value;
}

describe('delivery state transitions', () => {
  it('rejects illegal transitions with ConflictError', () => {
    expect(canTransition('pending', 'delivered')).toBe(false);
    const bad = assertTransition('pending', 'delivered');
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error).toBeInstanceOf(ConflictError);
      expect(bad.error.details?.field).toBe('state');
      expect(bad.error.details?.reason).toBe('illegal_delivery_transition');
    }

    expect(canTransition('delivered', 'pending')).toBe(false);
    expect(canTransition('poisoned', 'sending')).toBe(false);
    expect(canTransition('pending', 'sending')).toBe(true);
    expect(canTransition('sending', 'delayed')).toBe(true);
  });

  it('happy path pending → sending → delivered', () => {
    const r0 = freshRecord();
    const sending = beginSending(r0, 1_000);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;
    expect(sending.value.state).toBe('sending');
    expect(sending.value.attemptCount).toBe(1);

    const done = markDelivered(sending.value);
    expect(isOk(done)).toBe(true);
    if (!done.ok) return;
    expect(done.value.state).toBe('delivered');

    const again = markDelivered(done.value);
    expect(isErr(again)).toBe(true);
    if (!again.ok) {
      expect(again.error).toBeInstanceOf(ConflictError);
      expect(again.error.details?.field).toBe('state');
      expect(again.error.details?.reason).toBe('illegal_delivery_transition');
    }
  });
});

describe('retry delay: growth, ceiling, jitter', () => {
  it('grows exponentially and respects maxDelayMs ceiling', () => {
    // random=1 → delay = capped (upper bound)
    const d1 = computeRetryDelayMs(policy, 1, 1);
    const d2 = computeRetryDelayMs(policy, 2, 1);
    const d3 = computeRetryDelayMs(policy, 3, 1);
    const d4 = computeRetryDelayMs(policy, 4, 1);
    const d5 = computeRetryDelayMs(policy, 5, 1);
    expect(isOk(d1) && d1.value).toBe(1_000); // 1000 * 2^0
    expect(isOk(d2) && d2.value).toBe(2_000); // 1000 * 2^1
    expect(isOk(d3) && d3.value).toBe(4_000); // 1000 * 2^2
    expect(isOk(d4) && d4.value).toBe(8_000); // 1000 * 2^3 = 8000
    expect(isOk(d5) && d5.value).toBe(8_000); // capped at maxDelayMs
  });

  it('keeps jitter within [capped*(1-j), capped]', () => {
    const attempt = 3; // capped = 4000
    const capped = 4_000;
    const low = capped * (1 - policy.jitterFraction); // 3200
    const at0 = computeRetryDelayMs(policy, attempt, 0);
    const at05 = computeRetryDelayMs(policy, attempt, 0.5);
    const at1 = computeRetryDelayMs(policy, attempt, 1);
    expect(isOk(at0) && at0.value).toBe(low);
    expect(isOk(at1) && at1.value).toBe(capped);
    expect(isOk(at05) && at05.value).toBe(low + (capped - low) * 0.5);

    const randomLow = computeRetryDelayMs(policy, 1, -0.01);
    expect(isErr(randomLow)).toBe(true);
    if (!randomLow.ok) {
      expect(randomLow.error).toBeInstanceOf(ValidationError);
      expect(randomLow.error.details?.field).toBe('random');
      expect(randomLow.error.details?.reason).toBe('out_of_range');
    }
    const randomHigh = computeRetryDelayMs(policy, 1, 1.01);
    expect(isErr(randomHigh)).toBe(true);
    if (!randomHigh.ok) {
      expect(randomHigh.error).toBeInstanceOf(ValidationError);
      expect(randomHigh.error.details?.field).toBe('random');
      expect(randomHigh.error.details?.reason).toBe('out_of_range');
    }
  });
});

describe('failDelivery: exhaustion and permanent errors', () => {
  it('poisons after maxAttempts without further delay', () => {
    let record = freshRecord();
    let nowMs = 10_000;
    // Burn attempts 1..maxAttempts with transient failures
    for (let i = 0; i < policy.maxAttempts; i += 1) {
      if (record.state === 'delayed' && record.nextAttemptAtMs !== null) {
        nowMs = record.nextAttemptAtMs;
      }
      const sending = beginSending(record, nowMs);
      expect(isOk(sending)).toBe(true);
      if (!sending.ok) return;
      const failed = failDelivery({
        record: sending.value,
        errorKind: 'transient',
        policy,
        nowMs,
        random: 1,
      });
      expect(isOk(failed)).toBe(true);
      if (!failed.ok) return;
      if (i < policy.maxAttempts - 1) {
        expect(failed.value.state).toBe('delayed');
        expect(failed.value.nextAttemptAtMs).not.toBeNull();
        record = failed.value;
      } else {
        expect(failed.value.state).toBe('poisoned');
        expect(failed.value.nextAttemptAtMs).toBeNull();
        expect(failed.value.attemptCount).toBe(policy.maxAttempts);
      }
    }
  });

  it('permanent error poisons immediately without retry', () => {
    const pending = freshRecord();
    const sending = beginSending(pending, 5_000);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;

    const failed = failDelivery({
      record: sending.value,
      errorKind: 'permanent',
      policy,
      nowMs: 5_000,
      random: 0.5,
    });
    expect(isOk(failed)).toBe(true);
    if (!failed.ok) return;
    expect(failed.value.state).toBe('poisoned');
    expect(failed.value.lastErrorKind).toBe('permanent');
    expect(failed.value.attemptCount).toBe(1);
    expect(failed.value.nextAttemptAtMs).toBeNull();

    // Cannot restart a poisoned record
    const restart = beginSending(failed.value, 6_000);
    expect(isErr(restart)).toBe(true);
    if (!restart.ok) {
      expect(restart.error).toBeInstanceOf(ConflictError);
      expect(restart.error.details?.field).toBe('state');
      expect(restart.error.details?.reason).toBe('illegal_delivery_transition');
    }
  });

  it('schedules delayed retry with injected nowMs + delay', () => {
    const pending = freshRecord();
    const sending = beginSending(pending, 1_000);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;

    const failed = failDelivery({
      record: sending.value,
      errorKind: 'transient',
      policy,
      nowMs: 1_000,
      random: 1, // delay = 1000
    });
    expect(isOk(failed)).toBe(true);
    if (!failed.ok) return;
    expect(failed.value.state).toBe('delayed');
    expect(failed.value.nextAttemptAtMs).toBe(2_000);

    const tooEarly = beginSending(failed.value, 1_999);
    expect(isErr(tooEarly)).toBe(true);
    if (!tooEarly.ok) {
      expect(tooEarly.error).toBeInstanceOf(ConflictError);
      expect(tooEarly.error.details?.field).toBe('nextAttemptAtMs');
      expect(tooEarly.error.details?.reason).toBe('retry_not_due');
    }

    const ready = beginSending(failed.value, 2_000);
    expect(isOk(ready)).toBe(true);
    if (!ready.ok) return;
    expect(ready.value.state).toBe('sending');
    expect(ready.value.attemptCount).toBe(2);
  });
});

describe('partition ordering', () => {
  it('preserves ULID order within the same partition key', () => {
    // Fixed ULIDs: lexicographically a < b < c
    const a = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const b = '01ARZ3NDEKTSV4RRFFQ69G5FAW';
    const c = '01ARZ3NDEKTSV4RRFFQ69G5FAX';
    expect(a < b && b < c).toBe(true);

    const pk = partitionKey('tenant/x');
    const items = [
      { partitionKey: pk, eventId: c },
      { partitionKey: pk, eventId: a },
      { partitionKey: pk, eventId: b },
    ];
    const sorted = sortByPartitionOrder(items);
    expect(sorted.map((x) => x.eventId)).toEqual([a, b, c]);

    expect(comparePartitionOrder(items[1]!, items[0]!)).toBeLessThan(0);
    expect(canDeliverInPartitionOrder({ partitionKey: pk, eventId: a }, null)).toBe(
      true,
    );
    expect(canDeliverInPartitionOrder({ partitionKey: pk, eventId: b }, a)).toBe(true);
    expect(canDeliverInPartitionOrder({ partitionKey: pk, eventId: a }, b)).toBe(false);

    const violation = assertPartitionDeliveryOrder(
      { partitionKey: pk, eventId: a },
      b,
    );
    expect(isErr(violation)).toBe(true);
    if (!violation.ok) {
      expect(violation.error).toBeInstanceOf(ConflictError);
      expect(violation.error.details?.field).toBe('eventId');
      expect(violation.error.details?.reason).toBe('partition_order_violation');
    }
  });

  it('does not compare across different partitions', () => {
    const early = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const late = '01ARZ3NDEKTSV4RRFFQ69G5FAX';
    // Different partitions: order helper sorts by key first; delivery gate is per-key.
    expect(
      canDeliverInPartitionOrder(
        { partitionKey: 'p2', eventId: early },
        late, // last delivered in another partition — caller must scope by key
      ),
    ).toBe(false); // same helper is key-agnostic on last id; use per-partition last
    // Documented usage: pass lastDelivered only for the same partition.
    expect(
      canDeliverInPartitionOrder({ partitionKey: 'p2', eventId: early }, null),
    ).toBe(true);
  });
});

describe('defaults', () => {
  it('exposes a sensible DEFAULT_RETRY_POLICY', () => {
    expect(DEFAULT_RETRY_POLICY.baseDelayMs).toBeGreaterThan(0);
    expect(DEFAULT_RETRY_POLICY.maxDelayMs).toBeGreaterThanOrEqual(
      DEFAULT_RETRY_POLICY.baseDelayMs,
    );
    expect(DEFAULT_RETRY_POLICY.maxAttempts).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_RETRY_POLICY.jitterFraction).toBeGreaterThanOrEqual(0);
    expect(DEFAULT_RETRY_POLICY.jitterFraction).toBeLessThanOrEqual(1);
  });

  it('rejects empty partition keys', () => {
    let emptyCaught: unknown;
    try {
      partitionKey('');
    } catch (e) {
      emptyCaught = e;
    }
    expect(emptyCaught).toBeInstanceOf(ValidationError);
    if (emptyCaught instanceof ValidationError) {
      expect(emptyCaught.details?.field).toBe('partitionKey');
      expect(emptyCaught.details?.reason).toBe('empty');
    }

    const bad = createDeliveryRecord({
      id: generateUlid(),
      eventId: generateUlid(),
      partitionKey: '   ',
    });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      expect(bad.error).toBeInstanceOf(ValidationError);
      expect(bad.error.details?.field).toBe('partitionKey');
      expect(bad.error.details?.reason).toBe('empty');
    }
  });
});

describe('requeuePoisoned', () => {
  function poisonedRecord(eventId = generateUlid()): DeliveryRecord {
    const pending = freshRecord(eventId);
    const sending = beginSending(pending, 1_000);
    if (!sending.ok) throw sending.error;
    const failed = failDelivery({
      record: sending.value,
      errorKind: 'permanent',
      policy,
      nowMs: 1_000,
      random: 0.5,
    });
    if (!failed.ok) throw failed.error;
    expect(failed.value.state).toBe('poisoned');
    return failed.value;
  }

  it('rejects each non-poisoned state with ConflictError', () => {
    const states: DeliveryState[] = ['pending', 'sending', 'delivered', 'delayed'];
    for (const state of states) {
      const base = freshRecord();
      let record: DeliveryRecord = base;
      if (state === 'sending') {
        const s = beginSending(base, 1_000);
        if (!s.ok) throw s.error;
        record = s.value;
      } else if (state === 'delivered') {
        const s = beginSending(base, 1_000);
        if (!s.ok) throw s.error;
        const d = markDelivered(s.value);
        if (!d.ok) throw d.error;
        record = d.value;
      } else if (state === 'delayed') {
        const s = beginSending(base, 1_000);
        if (!s.ok) throw s.error;
        const f = failDelivery({
          record: s.value,
          errorKind: 'transient',
          policy,
          nowMs: 1_000,
          random: 1,
        });
        if (!f.ok) throw f.error;
        record = f.value;
      }
      expect(record.state).toBe(state);

      const result = requeuePoisoned({
        record,
        lastDeliveredEventId: null,
      });
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ConflictError);
        expect(result.error.details?.reason).toBe('illegal_delivery_transition');
        expect(result.error.details?.field).toBe('state');
        expect(result.error.details?.from).toBe(state);
        expect(result.error.details?.to).toBe('pending');
      }
    }
  });

  it('moves poisoned → pending and resets attempt/error/schedule fields', () => {
    const poisoned = poisonedRecord();
    expect(poisoned.attemptCount).toBeGreaterThan(0);
    expect(poisoned.lastErrorKind).toBe('permanent');

    const result = requeuePoisoned({
      record: poisoned,
      lastDeliveredEventId: null,
    });
    expect(isOk(result)).toBe(true);
    if (!result.ok) return;
    expect(result.value.record.state).toBe('pending');
    expect(result.value.record.attemptCount).toBe(0);
    expect(result.value.record.nextAttemptAtMs).toBeNull();
    expect(result.value.record.lastErrorKind).toBeNull();
    expect(result.value.record.id).toBe(poisoned.id);
    expect(result.value.record.eventId).toBe(poisoned.eventId);
  });

  it('allows poisoned→pending and still forbids poisoned→sending', () => {
    expect(canTransition('poisoned', 'pending')).toBe(true);
    expect(canTransition('poisoned', 'sending')).toBe(false);
  });

  it('breaksPartitionOrder is false when lastDeliveredEventId is null', () => {
    const poisoned = poisonedRecord();
    const result = requeuePoisoned({
      record: poisoned,
      lastDeliveredEventId: null,
    });
    expect(isOk(result)).toBe(true);
    if (!result.ok) return;
    expect(result.value.breaksPartitionOrder).toBe(false);
  });

  it('breaksPartitionOrder is false when record.eventId > last delivered', () => {
    const earlier = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const later = '01ARZ3NDEKTSV4RRFFQ69G5FAX';
    expect(earlier < later).toBe(true);
    const poisoned = poisonedRecord(later);
    const result = requeuePoisoned({
      record: poisoned,
      lastDeliveredEventId: earlier,
    });
    expect(isOk(result)).toBe(true);
    if (!result.ok) return;
    expect(result.value.breaksPartitionOrder).toBe(false);
    expect(result.value.record.state).toBe('pending');
  });

  it('breaksPartitionOrder is true when record.eventId < last delivered but still requeues', () => {
    const earlier = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    const later = '01ARZ3NDEKTSV4RRFFQ69G5FAX';
    expect(earlier < later).toBe(true);
    const poisoned = poisonedRecord(earlier);
    const result = requeuePoisoned({
      record: poisoned,
      lastDeliveredEventId: later,
    });
    expect(isOk(result)).toBe(true);
    if (!result.ok) return;
    expect(result.value.breaksPartitionOrder).toBe(true);
    expect(result.value.record.state).toBe('pending');
    expect(result.value.record.attemptCount).toBe(0);
  });

  it('does not mutate input and freezes the result', () => {
    const poisoned = poisonedRecord();
    const snapshot = { ...poisoned };
    const input = {
      record: poisoned,
      lastDeliveredEventId: '01ARZ3NDEKTSV4RRFFQ69G5FAX' as string | null,
    };
    const inputSnapshot = { ...input, record: { ...poisoned } };

    const result = requeuePoisoned(input);
    expect(isOk(result)).toBe(true);
    if (!result.ok) return;

    expect(poisoned).toEqual(snapshot);
    expect(input.record).toEqual(inputSnapshot.record);
    expect(input.lastDeliveredEventId).toBe(inputSnapshot.lastDeliveredEventId);

    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.record)).toBe(true);
  });
});


describe('validateRetryPolicy (FND-CORE-11)', () => {
  const valid: RetryPolicy = {
    baseDelayMs: 1_000,
    maxDelayMs: 8_000,
    maxAttempts: 4,
    jitterFraction: 0.2,
  };

  it('accepts a well-formed policy (happy path and boundaries)', () => {
    expect(validateRetryPolicy(valid)).toEqual({ ok: true, value: true });
    // maxDelayMs may equal baseDelayMs
    expect(
      validateRetryPolicy({ ...valid, maxDelayMs: 1_000 }),
    ).toEqual({ ok: true, value: true });
    // jitterFraction bounds inclusive
    expect(validateRetryPolicy({ ...valid, jitterFraction: 0 })).toEqual({
      ok: true,
      value: true,
    });
    expect(validateRetryPolicy({ ...valid, jitterFraction: 1 })).toEqual({
      ok: true,
      value: true,
    });
    expect(validateRetryPolicy({ ...valid, maxAttempts: 1 })).toEqual({
      ok: true,
      value: true,
    });
  });

  it('rejects invalid baseDelayMs with exact field/reason', () => {
    for (const baseDelayMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = validateRetryPolicy({ ...valid, baseDelayMs });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('baseDelayMs');
        expect(r.error.details?.reason).toBe('invalid');
      }
    }
  });

  it('rejects invalid maxDelayMs with exact field/reason', () => {
    for (const maxDelayMs of [999, 0, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const r = validateRetryPolicy({ ...valid, maxDelayMs });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('maxDelayMs');
        expect(r.error.details?.reason).toBe('invalid');
      }
    }
  });

  it('rejects invalid maxAttempts with exact field/reason', () => {
    for (const maxAttempts of [0, -1, 1.5, Number.NaN]) {
      const r = validateRetryPolicy({ ...valid, maxAttempts });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('maxAttempts');
        expect(r.error.details?.reason).toBe('invalid');
      }
    }
  });

  it('rejects out-of-range jitterFraction with exact field/reason', () => {
    for (const jitterFraction of [-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = validateRetryPolicy({ ...valid, jitterFraction });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('jitterFraction');
        expect(r.error.details?.reason).toBe('out_of_range');
      }
    }
  });
});


describe('FND-CORE-12 DEFAULT_RETRY_POLICY freeze', () => {
  it('mutation of DEFAULT_RETRY_POLICY does not change values', () => {
    const snapshot = { ...DEFAULT_RETRY_POLICY };
    expect(snapshot.baseDelayMs).toBe(1_000);
    expect(snapshot.maxDelayMs).toBe(60_000);
    expect(snapshot.maxAttempts).toBe(8);
    expect(snapshot.jitterFraction).toBe(0.2);

    try {
      (DEFAULT_RETRY_POLICY as { baseDelayMs: number }).baseDelayMs = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_RETRY_POLICY as { maxDelayMs: number }).maxDelayMs = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_RETRY_POLICY as { maxAttempts: number }).maxAttempts = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_RETRY_POLICY as { jitterFraction: number }).jitterFraction = 0;
    } catch {
      /* frozen */
    }

    expect(DEFAULT_RETRY_POLICY.baseDelayMs).toBe(snapshot.baseDelayMs);
    expect(DEFAULT_RETRY_POLICY.maxDelayMs).toBe(snapshot.maxDelayMs);
    expect(DEFAULT_RETRY_POLICY.maxAttempts).toBe(snapshot.maxAttempts);
    expect(DEFAULT_RETRY_POLICY.jitterFraction).toBe(snapshot.jitterFraction);
  });

  it('custom retry policy works and does not mutate defaults', () => {
    const snapshot = { ...DEFAULT_RETRY_POLICY };
    const custom: RetryPolicy = {
      baseDelayMs: 500,
      maxDelayMs: 2_000,
      maxAttempts: 3,
      jitterFraction: 0,
    };
    const delay = computeRetryDelayMs(custom, 1, 0);
    expect(isOk(delay)).toBe(true);
    if (delay.ok) expect(delay.value).toBe(500);

    const badPolicy = validateRetryPolicy({
      baseDelayMs: -1,
      maxDelayMs: 1_000,
      maxAttempts: 3,
      jitterFraction: 0,
    });
    expect(isErr(badPolicy)).toBe(true);
    if (!badPolicy.ok) {
      expect(badPolicy.error.details?.field).toBe('baseDelayMs');
      expect(badPolicy.error.details?.reason).toBe('invalid');
    }

    expect(DEFAULT_RETRY_POLICY.baseDelayMs).toBe(snapshot.baseDelayMs);
    expect(DEFAULT_RETRY_POLICY.maxDelayMs).toBe(snapshot.maxDelayMs);
    expect(DEFAULT_RETRY_POLICY.maxAttempts).toBe(snapshot.maxAttempts);
    expect(DEFAULT_RETRY_POLICY.jitterFraction).toBe(snapshot.jitterFraction);
  });
});
