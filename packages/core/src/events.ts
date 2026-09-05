/**
 * Domain event envelope, schema-version reads, causality, and pure idempotency.
 * Storage / outbox / HTTP are out of scope — only types and pure functions.
 */

import { createHash } from 'node:crypto';

import type { UtcInstant } from './datetime.js';
import { ConflictError, ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { isUlid, type Ulid } from './ulid.js';

/**
 * Machine event type, e.g. `commerce.order.confirmed`.
 * Not a human-readable label — see PILOT-1-DOMAIN-EVENTS.md.
 */
export type EventType = string & { readonly __brand: 'EventType' };

/** Client- or producer-supplied idempotency key (opaque string). */
export type IdempotencyKey = string & { readonly __brand: 'IdempotencyKey' };

/**
 * Domain event envelope (TypeScript camelCase; wire mapping is elsewhere).
 *
 * Compatibility rule (schemaVersion):
 * - A reader at current schema version N accepts events with
 *   `1 <= schemaVersion <= N`.
 * - Version N-1 payloads remain readable: new fields in N are optional on read;
 *   removing, renaming, or changing the meaning of an existing field requires a
 *   new schemaVersion and an explicit upcaster (not provided here).
 * - `schemaVersion < 1` or `schemaVersion > N` → ValidationError.
 */
export type DomainEvent<TPayload = Readonly<Record<string, unknown>>> = {
  readonly id: Ulid;
  readonly type: EventType;
  readonly tenantId: Ulid;
  readonly actorId: Ulid;
  readonly occurredAt: UtcInstant;
  /** Request / correlation id tying the event to an inbound request. */
  readonly requestId: string;
  readonly schemaVersion: number;
  readonly payload: TPayload;
  /** Prior event that caused this one (causality / causation). */
  readonly causedByEventId?: Ulid;
};

export type IdempotencyRecord = {
  readonly key: IdempotencyKey;
  /** Stable fingerprint of the operation content (see `contentFingerprint`). */
  readonly contentFingerprint: string;
};

export type IdempotencyOutcome = 'accept' | 'replay';

const EVENT_TYPE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function eventType(value: string): EventType {
  if (!EVENT_TYPE_RE.test(value)) {
    throw new ValidationError({ field: 'type', reason: 'invalid_event_type' });
  }
  return value as EventType;
}

export function idempotencyKey(value: string): IdempotencyKey {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError({ field: 'idempotencyKey', reason: 'empty' });
  }
  return value as IdempotencyKey;
}

export type CreateDomainEventInput<TPayload = Readonly<Record<string, unknown>>> = {
  readonly id: Ulid;
  readonly type: EventType | string;
  readonly tenantId: Ulid;
  readonly actorId: Ulid;
  readonly occurredAt: UtcInstant;
  readonly requestId: string;
  readonly schemaVersion: number;
  readonly payload: TPayload;
  readonly causedByEventId?: Ulid;
};

function assertUlidField(field: string, value: string): Result<Ulid, ValidationError> {
  if (!isUlid(value)) {
    return err(new ValidationError({ field, reason: 'invalid_ulid' }));
  }
  return ok(value);
}

/**
 * Build a validated domain event. Rejects empty requestId and non-positive versions.
 */
export function createDomainEvent<TPayload extends Readonly<Record<string, unknown>>>(
  input: CreateDomainEventInput<TPayload>,
): Result<DomainEvent<TPayload>, ValidationError> {
  const id = assertUlidField('id', input.id);
  if (!id.ok) return id;

  const tenantId = assertUlidField('tenantId', input.tenantId);
  if (!tenantId.ok) return tenantId;

  const actorId = assertUlidField('actorId', input.actorId);
  if (!actorId.ok) return actorId;

  if (input.causedByEventId !== undefined) {
    const caused = assertUlidField('causedByEventId', input.causedByEventId);
    if (!caused.ok) return caused;
  }

  if (typeof input.requestId !== 'string' || input.requestId.trim().length === 0) {
    return err(new ValidationError({ field: 'requestId', reason: 'empty' }));
  }

  if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1) {
    return err(
      new ValidationError({ field: 'schemaVersion', reason: 'invalid_schema_version' }),
    );
  }

  if (!(input.occurredAt instanceof Date) || Number.isNaN(input.occurredAt.getTime())) {
    return err(new ValidationError({ field: 'occurredAt', reason: 'invalid_instant' }));
  }

  let type: EventType;
  try {
    type = eventType(String(input.type));
  } catch (e) {
    if (e instanceof ValidationError) return err(e);
    throw e;
  }

  const event: DomainEvent<TPayload> = {
    id: id.value,
    type,
    tenantId: tenantId.value,
    actorId: actorId.value,
    occurredAt: input.occurredAt,
    requestId: input.requestId,
    schemaVersion: input.schemaVersion,
    payload: input.payload,
    ...(input.causedByEventId !== undefined
      ? { causedByEventId: input.causedByEventId }
      : {}),
  };
  return ok(event);
}

/**
 * Read an already-built event under reader schema version `currentSchemaVersion`.
 * Implements the compatibility rule documented on `DomainEvent`.
 */
export function readDomainEvent<TPayload extends Readonly<Record<string, unknown>>>(
  event: DomainEvent<TPayload>,
  currentSchemaVersion: number,
): Result<DomainEvent<TPayload>, ValidationError> {
  if (!Number.isInteger(currentSchemaVersion) || currentSchemaVersion < 1) {
    return err(
      new ValidationError({
        field: 'currentSchemaVersion',
        reason: 'invalid_schema_version',
      }),
    );
  }
  if (event.schemaVersion < 1 || event.schemaVersion > currentSchemaVersion) {
    return err(
      new ValidationError({
        field: 'schemaVersion',
        reason: 'incompatible_schema_version',
        eventSchemaVersion: event.schemaVersion,
        currentSchemaVersion,
      }),
    );
  }
  return ok(event);
}

/** Canonical JSON for stable content fingerprints (sorted object keys). */
function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = canonicalize(obj[k]);
  }
  return out;
}

/**
 * Stable SHA-256 fingerprint of operation content (hex).
 * Same logical payload → same fingerprint regardless of key order.
 */
export function contentFingerprint(content: unknown): string {
  const canonical = JSON.stringify(canonicalize(content));
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Pure idempotency decision (no store).
 *
 * - no prior record → `accept` (first effect)
 * - same key + same content fingerprint → `replay` (no second effect)
 * - same key + different fingerprint → `ConflictError` (not a silent overwrite)
 */
export function resolveIdempotency(
  existing: IdempotencyRecord | null,
  key: IdempotencyKey,
  content: unknown,
): Result<IdempotencyOutcome, ConflictError> {
  const fingerprint = contentFingerprint(content);
  if (existing === null) {
    return ok('accept');
  }
  if (existing.key !== key) {
    // Caller passed a mismatched record; treat as conflict rather than overwrite.
    return err(
      new ConflictError({
        field: 'idempotencyKey',
        reason: 'key_mismatch',
      }),
    );
  }
  if (existing.contentFingerprint === fingerprint) {
    return ok('replay');
  }
  return err(
    new ConflictError({
      field: 'idempotencyKey',
      reason: 'idempotency_conflict',
      key,
    }),
  );
}

/**
 * Convenience: build the record that should be stored after an `accept`.
 */
export function buildIdempotencyRecord(
  key: IdempotencyKey,
  content: unknown,
): IdempotencyRecord {
  return {
    key,
    contentFingerprint: contentFingerprint(content),
  };
}
