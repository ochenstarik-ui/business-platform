import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  generateUlid,
  isOk,
  isErr,
  createDeliveryRecord,
  beginSending,
  failDelivery,
  markDelivered,
  DEFAULT_RETRY_POLICY,
  type DeliveryRecord,
  selectDeliveryBatch,
} from '../src/index';

const NOW = 1_700_000_000_000;

function mustCreate(
  partition: string,
  eventId: string = generateUlid(),
): DeliveryRecord {
  const created = createDeliveryRecord({
    id: generateUlid(),
    eventId,
    partitionKey: partition,
  });
  if (!created.ok) throw created.error;
  return created.value;
}

function sortedUlids(n: number): string[] {
  const ids = Array.from({ length: n }, () => generateUlid());
  return ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function asDelayed(
  base: DeliveryRecord,
  nextAttemptAtMs: number | null,
): DeliveryRecord {
  return {
    ...base,
    state: 'delayed',
    attemptCount: Math.max(1, base.attemptCount),
    nextAttemptAtMs,
    lastErrorKind: 'transient',
  };
}

function asPoisoned(base: DeliveryRecord): DeliveryRecord {
  return {
    ...base,
    state: 'poisoned',
    attemptCount: Math.max(1, base.attemptCount),
    nextAttemptAtMs: null,
    lastErrorKind: 'permanent',
  };
}

function asDelivered(base: DeliveryRecord): DeliveryRecord {
  const sending = beginSending(base, NOW);
  if (!sending.ok) throw sending.error;
  const done = markDelivered(sending.value);
  if (!done.ok) throw done.error;
  return done.value;
}

describe('selectDeliveryBatch validation', () => {
  it('rejects non-object input', () => {
    for (const bad of [null, undefined, 'x', 1, true, []]) {
      const r = selectDeliveryBatch(bad);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('input');
        expect(r.error.details?.reason).toBe('invalid_type');
      }
    }
  });

  it('rejects records that are not an array', () => {
    for (const records of [null, undefined, 'x', 1, {}, true]) {
      const r = selectDeliveryBatch({ records, nowMs: NOW, limit: 1 });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.field).toBe('records');
        expect(r.error.details?.reason).toBe('invalid_type');
      }
    }
  });

  it('rejects nowMs that is not a safe integer', () => {
    for (const nowMs of [1.5, NaN, Infinity, -Infinity, '1000', null, undefined]) {
      const r = selectDeliveryBatch({ records: [], nowMs, limit: 1 });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.field).toBe('nowMs');
        expect(r.error.details?.reason).toBe('invalid_value');
      }
    }
  });

  it('rejects limit that is not a safe integer ≥ 1', () => {
    for (const limit of [0, -1, -10, 1.5, NaN, Infinity, '1', null, undefined]) {
      const r = selectDeliveryBatch({ records: [], nowMs: NOW, limit });
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details?.field).toBe('limit');
        expect(r.error.details?.reason).toBe('invalid_value');
      }
    }
  });
});

describe('selectDeliveryBatch selection', () => {
  it('blocks partition with sending — nothing taken, key in blockedPartitions', () => {
    const [e1, e2] = sortedUlids(2);
    const pending = mustCreate('tenant/a', e1);
    const sendingBase = mustCreate('tenant/a', e2);
    const sending = beginSending(sendingBase, NOW);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;

    const r = selectDeliveryBatch({
      records: [pending, sending.value],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.selected).toEqual([]);
    expect(r.value.blockedPartitions).toEqual(['tenant/a']);
  });

  it('takes delayed with past nextAttemptAtMs, skips future and null', () => {
    const [pastId, futureId, nullId] = sortedUlids(3);
    const past = asDelayed(mustCreate('p/past', pastId), NOW - 1);
    const future = asDelayed(mustCreate('p/future', futureId), NOW + 1);
    const delayedNull = asDelayed(mustCreate('p/null', nullId), null);

    const r = selectDeliveryBatch({
      records: [future, delayedNull, past],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.selected.map((x) => x.eventId)).toEqual([pastId]);
    expect(r.value.blockedPartitions).toEqual([]);
  });

  it('from three pending same partition takes exactly one — min eventId', () => {
    const [a, b, c] = sortedUlids(3);
    const records = [
      mustCreate('same/part', c),
      mustCreate('same/part', a),
      mustCreate('same/part', b),
    ];
    const r = selectDeliveryBatch({ records, nowMs: NOW, limit: 10 });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.selected).toHaveLength(1);
    expect(r.value.selected[0]?.eventId).toBe(a);
  });

  it('limit < available partitions takes earliest by eventId (shuffled input)', () => {
    const ids = sortedUlids(5);
    const partitions = ['z/5', 'y/4', 'x/3', 'w/2', 'v/1'];
    const records = ids.map((eventId, i) =>
      mustCreate(partitions[i]!, eventId),
    );
    // shuffle: reverse + rotate
    const shuffled = [
      records[3]!,
      records[0]!,
      records[4]!,
      records[1]!,
      records[2]!,
    ];
    const r = selectDeliveryBatch({
      records: shuffled,
      nowMs: NOW,
      limit: 2,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.selected.map((x) => x.eventId)).toEqual([ids[0], ids[1]]);
  });

  it('result order is independent of input order', () => {
    const [e1, e2, e3] = sortedUlids(3);
    const r1 = mustCreate('p/1', e1);
    const r2 = mustCreate('p/2', e2);
    const r3 = mustCreate('p/3', e3);

    const forward = selectDeliveryBatch({
      records: [r1, r2, r3],
      nowMs: NOW,
      limit: 10,
    });
    const reverse = selectDeliveryBatch({
      records: [r3, r2, r1],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(forward) && isOk(reverse)).toBe(true);
    if (!forward.ok || !reverse.ok) return;
    expect(forward.value.selected.map((x) => x.eventId)).toEqual([e1, e2, e3]);
    expect(reverse.value.selected.map((x) => x.eventId)).toEqual([e1, e2, e3]);
  });

  it('two identical calls yield identical results', () => {
    const [e1, e2] = sortedUlids(2);
    const input = {
      records: [
        mustCreate('a/1', e2),
        mustCreate('b/1', e1),
        asDelayed(mustCreate('c/1'), NOW - 5),
      ],
      nowMs: NOW,
      limit: 10,
    };
    const a = selectDeliveryBatch(input);
    const b = selectDeliveryBatch(input);
    expect(a).toEqual(b);
  });

  it('skips delivered and poisoned', () => {
    const pending = mustCreate('ok/1');
    const delivered = asDelivered(mustCreate('done/1'));
    const poisoned = asPoisoned(mustCreate('bad/1'));
    const r = selectDeliveryBatch({
      records: [delivered, poisoned, pending],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.selected.map((x) => x.partitionKey)).toEqual(['ok/1']);
  });

  it('blockedPartitions sorted ascending unique', () => {
    const s1 = beginSending(mustCreate('b/part'), NOW);
    const s2 = beginSending(mustCreate('a/part'), NOW);
    const s3 = beginSending(mustCreate('b/part'), NOW);
    expect(isOk(s1) && isOk(s2) && isOk(s3)).toBe(true);
    if (!s1.ok || !s2.ok || !s3.ok) return;
    const r = selectDeliveryBatch({
      records: [s1.value, s2.value, s3.value, mustCreate('c/free')],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.blockedPartitions).toEqual(['a/part', 'b/part']);
    expect(r.value.selected).toHaveLength(1);
    expect(r.value.selected[0]?.partitionKey).toBe('c/free');
  });

  it('does not mutate input records array', () => {
    const rec = mustCreate('m/1');
    const records: DeliveryRecord[] = [rec];
    const snapshot = [...records];
    selectDeliveryBatch({ records, nowMs: NOW, limit: 1 });
    expect(records).toEqual(snapshot);
    expect(records[0]).toBe(rec);
  });

  it('result is deeply frozen', () => {
    const sending = beginSending(mustCreate('f/block'), NOW);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;
    const r = selectDeliveryBatch({
      records: [mustCreate('f/1'), mustCreate('f/2'), sending.value],
      nowMs: NOW,
      limit: 10,
    });
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(Object.isFrozen(r.value)).toBe(true);
    expect(Object.isFrozen(r.value.selected)).toBe(true);
    expect(Object.isFrozen(r.value.blockedPartitions)).toBe(true);
    for (const rec of r.value.selected) {
      expect(Object.isFrozen(rec)).toBe(true);
    }
    expect(() => {
      (r.value.selected as DeliveryRecord[]).push(mustCreate('f/x'));
    }).toThrow();
    expect(() => {
      (r.value.blockedPartitions as string[]).push('x');
    }).toThrow();
  });

  it('can build delayed via failDelivery helper', () => {
    const base = mustCreate('retry/1');
    const sending = beginSending(base, NOW);
    expect(isOk(sending)).toBe(true);
    if (!sending.ok) return;
    const failed = failDelivery({
      record: sending.value,
      errorKind: 'transient',
      policy: DEFAULT_RETRY_POLICY,
      nowMs: NOW,
      random: 0,
    });
    expect(isOk(failed)).toBe(true);
    if (!failed.ok) return;
    expect(failed.value.state).toBe('delayed');
    // not yet due
    const tooSoon = selectDeliveryBatch({
      records: [failed.value],
      nowMs: NOW,
      limit: 1,
    });
    expect(isOk(tooSoon) && tooSoon.value.selected).toEqual([]);
    // due
    const dueAt = failed.value.nextAttemptAtMs!;
    const due = selectDeliveryBatch({
      records: [failed.value],
      nowMs: dueAt,
      limit: 1,
    });
    expect(isOk(due)).toBe(true);
    if (!due.ok) return;
    expect(due.value.selected).toHaveLength(1);
  });
});
