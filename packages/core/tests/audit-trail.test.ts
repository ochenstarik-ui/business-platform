import { describe, it, expect } from 'vitest';
import {
  createDomainEvent,
  generateUlid,
  fromUnixMs,
  isOk,
  isErr,
  FIELD_ABSENT,
  fieldValue,
  buildFieldHistory,
  reconstructRecordAt,
  groupHistoryByField,
  isAbsent,
  isRedacted,
  type DomainEvent,
  type Ulid,
  type UtcInstant,
} from '../src/index';

const TENANT = generateUlid();
const ACTOR_A = generateUlid();
const ACTOR_B = generateUlid();

function instant(ms: number): UtcInstant {
  const r = fromUnixMs(ms);
  if (!r.ok) throw r.error;
  return r.value;
}

function changeEvent(opts: {
  id?: Ulid;
  actorId?: Ulid;
  at: number;
  changes: ReadonlyArray<Record<string, unknown>>;
}): DomainEvent {
  const created = createDomainEvent({
    id: opts.id ?? generateUlid(),
    type: 'entity.field_changed',
    tenantId: TENANT,
    actorId: opts.actorId ?? ACTOR_A,
    occurredAt: instant(opts.at),
    requestId: `req_${opts.at}`,
    schemaVersion: 1,
    payload: { changes: opts.changes },
  });
  if (!created.ok) throw created.error;
  return created.value;
}

describe('absent vs empty', () => {
  it('treats missing field and cleared field as different history steps', () => {
    const events = [
      changeEvent({
        at: 1_000,
        changes: [
          {
            field: 'nickname',
            from: FIELD_ABSENT,
            to: fieldValue('Ada'),
          },
        ],
      }),
      changeEvent({
        at: 2_000,
        changes: [
          {
            field: 'nickname',
            from: fieldValue('Ada'),
            to: fieldValue(null),
          },
        ],
      }),
    ];

    const history = buildFieldHistory(events);
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;

    expect(history.value).toHaveLength(2);
    const [created, cleared] = history.value;
    expect(created!.from).toEqual(FIELD_ABSENT);
    expect(created!.to).toEqual(fieldValue('Ada'));
    expect(isAbsent(created!.from)).toBe(true);

    expect(cleared!.from).toEqual(fieldValue('Ada'));
    expect(cleared!.to).toEqual(fieldValue(null));
    expect(isAbsent(cleared!.to)).toBe(false);

    // Point-in-time: after clear, field exists with null — not omitted.
    const atClear = reconstructRecordAt(events, instant(2_000));
    expect(isOk(atClear)).toBe(true);
    if (atClear.ok) {
      expect(Object.prototype.hasOwnProperty.call(atClear.value, 'nickname')).toBe(true);
      expect(atClear.value.nickname).toBeNull();
    }

    // Before first set — field absent → omitted from snapshot.
    const before = reconstructRecordAt(events, instant(500));
    expect(isOk(before)).toBe(true);
    if (before.ok) {
      expect(Object.prototype.hasOwnProperty.call(before.value, 'nickname')).toBe(false);
    }
  });

  it('legacy old_value/new_value: missing key = absent, null = empty', () => {
    const events = [
      changeEvent({
        at: 1_000,
        // first appearance: no old_value key → absent → 'x'
        changes: [{ field: 'title', new_value: 'x' }],
      }),
      changeEvent({
        at: 2_000,
        changes: [{ field: 'title', old_value: 'x', new_value: null }],
      }),
    ];
    const history = buildFieldHistory(events);
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;
    expect(history.value[0]!.from).toEqual(FIELD_ABSENT);
    expect(history.value[0]!.to).toEqual(fieldValue('x'));
    expect(history.value[1]!.to).toEqual(fieldValue(null));
  });
});

describe('point-in-time reconstruction', () => {
  it('rebuilds record state at a given instant', () => {
    const events = [
      changeEvent({
        at: 1_000,
        changes: [
          { field: 'name', from: FIELD_ABSENT, to: fieldValue('v1') },
          { field: 'status', from: FIELD_ABSENT, to: fieldValue('draft') },
        ],
      }),
      changeEvent({
        at: 2_000,
        changes: [{ field: 'name', from: fieldValue('v1'), to: fieldValue('v2') }],
      }),
      changeEvent({
        at: 3_000,
        changes: [{ field: 'status', from: fieldValue('draft'), to: fieldValue('live') }],
      }),
    ];

    const mid = reconstructRecordAt(events, instant(2_000));
    expect(mid).toEqual({
      ok: true,
      value: { name: 'v2', status: 'draft' },
    });

    const end = reconstructRecordAt(events, instant(3_000));
    expect(end).toEqual({
      ok: true,
      value: { name: 'v2', status: 'live' },
    });
  });
});

describe('collapse noise', () => {
  it('folds a burst of same-field edits by one actor into one history row', () => {
    const events = [
      changeEvent({
        at: 1_000,
        changes: [{ field: 'bio', from: FIELD_ABSENT, to: fieldValue('a') }],
      }),
      changeEvent({
        at: 1_100,
        changes: [{ field: 'bio', from: fieldValue('a'), to: fieldValue('ab') }],
      }),
      changeEvent({
        at: 1_200,
        changes: [{ field: 'bio', from: fieldValue('ab'), to: fieldValue('abc') }],
      }),
      // outside window
      changeEvent({
        at: 5_000,
        changes: [{ field: 'bio', from: fieldValue('abc'), to: fieldValue('abc!') }],
      }),
    ];

    const history = buildFieldHistory(events, { collapseWindowMs: 500 });
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;

    expect(history.value).toHaveLength(2);
    expect(history.value[0]!.from).toEqual(FIELD_ABSENT);
    expect(history.value[0]!.to).toEqual(fieldValue('abc'));
    expect(history.value[0]!.collapsedCount).toBe(3);
    expect(history.value[0]!.occurredAt.getTime()).toBe(1_200);

    expect(history.value[1]!.to).toEqual(fieldValue('abc!'));
    expect(history.value[1]!.collapsedCount).toBe(1);
  });

  it('does not collapse across different actors', () => {
    const events = [
      changeEvent({
        at: 1_000,
        actorId: ACTOR_A,
        changes: [{ field: 'bio', from: FIELD_ABSENT, to: fieldValue('a') }],
      }),
      changeEvent({
        at: 1_100,
        actorId: ACTOR_B,
        changes: [{ field: 'bio', from: fieldValue('a'), to: fieldValue('b') }],
      }),
    ];
    const history = buildFieldHistory(events, { collapseWindowMs: 500 });
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;
    expect(history.value).toHaveLength(2);
    expect(history.value[0]!.actorId).toBe(ACTOR_A);
    expect(history.value[1]!.actorId).toBe(ACTOR_B);
  });
});

describe('sensitive fields', () => {
  it('records the fact of change but never stores plaintext values', () => {
    const events = [
      changeEvent({
        at: 1_000,
        changes: [
          { field: 'passwordHash', from: FIELD_ABSENT, to: fieldValue('secret-1') },
          { field: 'email', from: FIELD_ABSENT, to: fieldValue('a@b.c') },
        ],
      }),
      changeEvent({
        at: 2_000,
        changes: [
          {
            field: 'passwordHash',
            from: fieldValue('secret-1'),
            to: fieldValue('secret-2'),
          },
        ],
      }),
    ];

    const opts = { sensitiveFields: ['passwordHash', 'token'] };
    const history = buildFieldHistory(events, opts);
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;

    const byField = groupHistoryByField(history.value);
    const pwd = byField.get('passwordHash')!;
    expect(pwd).toHaveLength(2);
    for (const entry of pwd) {
      expect(isRedacted(entry.from) || entry.from.kind === 'redacted').toBe(true);
      expect(isRedacted(entry.to)).toBe(true);
      // no plaintext leakage
      expect(JSON.stringify(entry)).not.toContain('secret');
    }

    const email = byField.get('email')!;
    expect(email[0]!.to).toEqual(fieldValue('a@b.c'));

    const snap = reconstructRecordAt(events, instant(2_000), opts);
    expect(isOk(snap)).toBe(true);
    if (snap.ok) {
      expect(snap.value).toEqual({ email: 'a@b.c' });
      expect(Object.prototype.hasOwnProperty.call(snap.value, 'passwordHash')).toBe(
        false,
      );
    }
  });
});

describe('out-of-order events', () => {
  it('sorts by occurredAt before building history and snapshots', () => {
    const earlyId = generateUlid();
    const lateId = generateUlid();
    // Deliberately shuffled input order.
    const events = [
      changeEvent({
        id: lateId,
        at: 3_000,
        changes: [{ field: 'n', from: fieldValue(1), to: fieldValue(2) }],
      }),
      changeEvent({
        id: earlyId,
        at: 1_000,
        changes: [{ field: 'n', from: FIELD_ABSENT, to: fieldValue(1) }],
      }),
    ];

    const history = buildFieldHistory(events);
    expect(isOk(history)).toBe(true);
    if (!history.ok) return;
    expect(history.value[0]!.to).toEqual(fieldValue(1));
    expect(history.value[1]!.to).toEqual(fieldValue(2));

    const mid = reconstructRecordAt(events, instant(2_000));
    expect(mid).toEqual({ ok: true, value: { n: 1 } });
  });
});

describe('validation', () => {
  it('rejects non-array payload.changes', () => {
    const bad = createDomainEvent({
      id: generateUlid(),
      type: 'entity.field_changed',
      tenantId: TENANT,
      actorId: ACTOR_A,
      occurredAt: instant(1),
      requestId: 'req',
      schemaVersion: 1,
      payload: { changes: 'nope' },
    });
    expect(isOk(bad)).toBe(true);
    if (!bad.ok) return;
    const history = buildFieldHistory([bad.value]);
    expect(isErr(history)).toBe(true);
  });
});
