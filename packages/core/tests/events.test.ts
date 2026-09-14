import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  ConflictError,
  ValidationError,
  generateUlid,
  nowUtc,
  eventType,
  idempotencyKey,
  createDomainEvent,
  readDomainEvent,
  contentFingerprint,
  resolveIdempotency,
  buildIdempotencyRecord,
  isOk,
  isErr,
  type DomainEvent,
} from '../src/index';

function sampleEvent(overrides: Partial<{
  schemaVersion: number;
  payload: Readonly<Record<string, unknown>>;
  causedByEventId: ReturnType<typeof generateUlid>;
  requestId: string;
}> = {}): DomainEvent {
  const created = createDomainEvent({
    id: generateUlid(),
    type: 'commerce.order.confirmed',
    tenantId: generateUlid(),
    actorId: generateUlid(),
    occurredAt: nowUtc(),
    requestId: overrides.requestId ?? 'req_test_1',
    schemaVersion: overrides.schemaVersion ?? 1,
    payload: overrides.payload ?? { orderId: generateUlid() },
    ...(overrides.causedByEventId !== undefined
      ? { causedByEventId: overrides.causedByEventId }
      : {}),
  });
  if (!created.ok) throw created.error;
  return created.value;
}

describe('eventType', () => {
  it('accepts machine names and rejects human labels', () => {
    expect(eventType('commerce.order.confirmed')).toBe('commerce.order.confirmed');

    // Human label with space — not a machine event type.
    let humanLabel: unknown;
    try {
      eventType('Order confirmed');
    } catch (e) {
      humanLabel = e;
    }
    expect(humanLabel).toBeInstanceOf(ValidationError);
    if (humanLabel instanceof ValidationError) {
      expect(humanLabel.details?.field).toBe('type');
      expect(humanLabel.details?.reason).toBe('invalid_event_type');
    }

    // PascalCase without dots — not a machine event type.
    let pascal: unknown;
    try {
      eventType('OrderConfirmed');
    } catch (e) {
      pascal = e;
    }
    expect(pascal).toBeInstanceOf(ValidationError);
    if (pascal instanceof ValidationError) {
      expect(pascal.details?.field).toBe('type');
      expect(pascal.details?.reason).toBe('invalid_event_type');
    }
  });
});

describe('createDomainEvent / causality', () => {
  it('builds an envelope with requestId and optional causedByEventId', () => {
    const cause = generateUlid();
    const event = sampleEvent({ causedByEventId: cause });
    expect(event.requestId).toBe('req_test_1');
    expect(event.causedByEventId).toBe(cause);
    expect(event.type).toBe('commerce.order.confirmed');
  });

  it('rejects empty requestId and bad schemaVersion', () => {
    const badReq = createDomainEvent({
      id: generateUlid(),
      type: 'core.user.invited',
      tenantId: generateUlid(),
      actorId: generateUlid(),
      occurredAt: nowUtc(),
      requestId: '  ',
      schemaVersion: 1,
      payload: {},
    });
    expect(isErr(badReq)).toBe(true);
    if (!badReq.ok) {
      expect(badReq.error).toBeInstanceOf(ValidationError);
      expect(badReq.error.details?.field).toBe('requestId');
      expect(badReq.error.details?.reason).toBe('empty');
    }

    const badVer = createDomainEvent({
      id: generateUlid(),
      type: 'core.user.invited',
      tenantId: generateUlid(),
      actorId: generateUlid(),
      occurredAt: nowUtc(),
      requestId: 'req_x',
      schemaVersion: 0,
      payload: {},
    });
    expect(isErr(badVer)).toBe(true);
    if (!badVer.ok) {
      expect(badVer.error).toBeInstanceOf(ValidationError);
      expect(badVer.error.details?.field).toBe('schemaVersion');
      expect(badVer.error.details?.reason).toBe('invalid_schema_version');
    }
  });
});

describe('schema version compatibility', () => {
  it('reads schemaVersion N-1 with reader at N', () => {
    const current = 2;
    const legacy = sampleEvent({
      schemaVersion: current - 1,
      payload: { orderId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' },
    });
    const read = readDomainEvent(legacy, current);
    expect(isOk(read)).toBe(true);
    if (read.ok) {
      expect(read.value.schemaVersion).toBe(1);
      expect(read.value.payload).toEqual(legacy.payload);
    }
  });

  it('rejects schemaVersion newer than the reader', () => {
    const future = sampleEvent({ schemaVersion: 3 });
    const read = readDomainEvent(future, 2);
    expect(isErr(read)).toBe(true);
    if (!read.ok) {
      expect(read.error).toBeInstanceOf(ValidationError);
      expect(read.error.details?.field).toBe('schemaVersion');
      expect(read.error.details?.reason).toBe('incompatible_schema_version');
    }
  });
});

describe('idempotency', () => {
  it('same key + same content → replay (no second effect)', () => {
    const key = idempotencyKey('idem_abc');
    const content = { action: 'confirm_order', orderId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' };
    const stored = buildIdempotencyRecord(key, content);
    const again = resolveIdempotency(stored, key, content);
    expect(again).toEqual({ ok: true, value: 'replay' });
  });

  it('same key + different content → conflict, not silent overwrite', () => {
    const key = idempotencyKey('idem_abc');
    const first = { action: 'confirm_order', orderId: '01ARZ3NDEKTSV4RRFFQ69G5FAV' };
    const stored = buildIdempotencyRecord(key, first);
    const clash = resolveIdempotency(stored, key, {
      action: 'confirm_order',
      orderId: '01BX5ZZKBKACTAV9WEVGEMMVRY',
    });
    expect(isErr(clash)).toBe(true);
    if (!clash.ok) {
      expect(clash.error).toBeInstanceOf(ConflictError);
      expect(clash.error.details?.field).toBe('idempotencyKey');
      expect(clash.error.details?.reason).toBe('idempotency_conflict');
    }
  });

  it('no prior record → accept; fingerprint is order-independent', () => {
    const key = idempotencyKey('idem_new');
    const first = resolveIdempotency(null, key, { b: 2, a: 1 });
    expect(first).toEqual({ ok: true, value: 'accept' });

    const fp1 = contentFingerprint({ a: 1, b: 2 });
    const fp2 = contentFingerprint({ b: 2, a: 1 });
    expect(fp1).toBe(fp2);
    expect(fp1).toBe(
      createHash('sha256').update(JSON.stringify({ a: 1, b: 2 }), 'utf8').digest('hex'),
    );
  });
});
