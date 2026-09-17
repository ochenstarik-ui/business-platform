import {
  type IdempotencyKey,
  type IdempotencyRecord,
  ValidationError,
  contentFingerprint,
  resolveIdempotency,
} from '@krona/core';
import {
  buildInboxClaim,
  buildInboxLookup,
} from '@krona/db';

export interface InboxDbClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null } | readonly Row[]>;
}

export interface InboxIncomingEvent<TPayload = unknown> {
  readonly idempotencyKey: string;
  readonly eventType: string;
  readonly payload?: TPayload;
  readonly content?: TPayload;
  readonly body?: TPayload;
  readonly data?: TPayload;
  readonly id?: string;
  readonly tenantId?: string;
  readonly idempotency_key?: string;
  readonly event_type?: string;
  readonly tenant_id?: string;
  readonly [key: string]: unknown;
}

export type InboxEventHandler<TPayload = unknown> = (
  event: InboxIncomingEvent<TPayload>,
  db: InboxDbClient,
) => Promise<unknown> | unknown;

export interface InboxConsumerOptions<TPayload = unknown> {
  readonly db: InboxDbClient;
  readonly tenantId: string;
  readonly consumer: string;
  readonly handler: InboxEventHandler<TPayload>;
  readonly event?: InboxIncomingEvent<TPayload>;
  readonly idempotencyKey?: string;
  readonly eventType?: string;
  readonly payload?: TPayload;
  readonly content?: TPayload;
  readonly tenant_id?: string;
  readonly consumer_name?: string;
  readonly consumerName?: string;
  readonly idempotency_key?: string;
  readonly event_type?: string;
}

export type InboxOutcome = 'processed' | 'replay' | 'conflict' | 'failed';

export interface InboxProcessResult {
  readonly outcome: InboxOutcome;
  readonly status: InboxOutcome;
  readonly idempotencyKey: string;
  readonly ok: boolean;
  readonly success: boolean;
  readonly decision?: 'accept' | 'replay' | 'conflict';
  readonly error?: unknown;
  readonly errorKind?: 'handler_error' | 'conflict' | 'db_error' | 'validation_error' | string;
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function deepFreeze<T>(obj: T): T {
  if (obj === null || typeof obj !== 'object' || Object.isFrozen(obj)) {
    return obj;
  }
  Object.getOwnPropertyNames(obj).forEach((prop) => {
    if (prop === 'db' || prop === 'client') return;
    const val = (obj as Record<string, unknown>)[prop];
    if (val !== null && typeof val === 'object') {
      deepFreeze(val);
    }
  });
  return Object.freeze(obj);
}

export async function consumeInboxEvent<TPayload = unknown>(
  options: InboxConsumerOptions<TPayload>,
  event?: InboxIncomingEvent<TPayload>,
): Promise<InboxProcessResult> {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new ValidationError({ field: 'options', reason: 'invalid_type' });
  }

  const db = options.db;
  if (!db || typeof db !== 'object' || typeof db.query !== 'function') {
    throw new ValidationError({ field: 'db', reason: 'invalid_type' });
  }

  const rawTenantId = hasOwn(options, 'tenantId')
    ? options.tenantId
    : (hasOwn(options, 'tenant_id') ? options.tenant_id : undefined);

  if (typeof rawTenantId !== 'string' || rawTenantId.length === 0 || rawTenantId !== rawTenantId.trim()) {
    throw new ValidationError({ field: 'tenantId', reason: 'invalid_type' });
  }
  const tenantId = rawTenantId;

  const rawConsumer = hasOwn(options, 'consumer')
    ? options.consumer
    : (hasOwn(options, 'consumerName')
        ? options.consumerName
        : (hasOwn(options, 'consumer_name') ? options.consumer_name : undefined));

  if (typeof rawConsumer !== 'string' || rawConsumer.length === 0 || rawConsumer !== rawConsumer.trim()) {
    throw new ValidationError({ field: 'consumer', reason: 'invalid_type' });
  }
  const consumer = rawConsumer;

  const handler = options.handler;
  if (typeof handler !== 'function') {
    throw new ValidationError({ field: 'handler', reason: 'invalid_type' });
  }

  const rawEvent = event ?? options.event ?? options;
  if (!rawEvent || typeof rawEvent !== 'object' || Array.isArray(rawEvent)) {
    throw new ValidationError({ field: 'event', reason: 'invalid_type' });
  }

  const ev = rawEvent as Record<string, unknown>;

  const rawKey = hasOwn(ev, 'idempotencyKey')
    ? ev.idempotencyKey
    : (hasOwn(ev, 'idempotency_key')
        ? ev.idempotency_key
        : (hasOwn(ev, 'key') ? ev.key : undefined));

  if (typeof rawKey !== 'string' || rawKey.length === 0 || rawKey !== rawKey.trim()) {
    throw new ValidationError({ field: 'idempotencyKey', reason: 'invalid_type' });
  }
  const idempotencyKey = rawKey;

  const rawType = hasOwn(ev, 'eventType')
    ? ev.eventType
    : (hasOwn(ev, 'event_type')
        ? ev.event_type
        : (hasOwn(ev, 'type') ? ev.type : undefined));
  const eventType = typeof rawType === 'string' ? rawType : '';

  let payload: unknown;
  if (hasOwn(ev, 'payload')) {
    payload = ev.payload;
  } else if (hasOwn(ev, 'content')) {
    payload = ev.content;
  } else if (hasOwn(ev, 'data')) {
    payload = ev.data;
  } else if (hasOwn(ev, 'body')) {
    payload = ev.body;
  } else if (event !== undefined || options.event !== undefined) {
    payload = ev;
  } else {
    const filtered: Record<string, unknown> = {};
    for (const k of Object.keys(ev)) {
      if (
        k !== 'db' &&
        k !== 'tenantId' &&
        k !== 'tenant_id' &&
        k !== 'consumer' &&
        k !== 'consumerName' &&
        k !== 'consumer_name' &&
        k !== 'handler' &&
        k !== 'idempotencyKey' &&
        k !== 'idempotency_key' &&
        k !== 'eventType' &&
        k !== 'event_type' &&
        k !== 'type'
      ) {
        filtered[k] = ev[k];
      }
    }
    payload = Object.keys(filtered).length > 0 ? filtered : undefined;
  }

  const rawId = hasOwn(ev, 'id') ? ev.id : (hasOwn(ev, 'recordId') ? ev.recordId : undefined);
  const id = typeof rawId === 'string' && rawId.length > 0 ? rawId : undefined;

  // 1. Transaction BEGIN
  await db.query('BEGIN');

  try {
    // 2. Set tenant isolation via app.tenant_id setting from options ONLY
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);

    // 3. Compute content fingerprint using @krona/core
    const fingerprint = contentFingerprint(payload);

    // 4. Claim record via @krona/db
    const claimRes = buildInboxClaim({
      tenantId,
      consumer,
      idempotencyKey,
      contentFingerprint: fingerprint,
      ...(eventType ? { eventType } : {}),
      ...(id ? { id } : {}),
    });
    if (!claimRes.ok) {
      throw 'error' in claimRes ? claimRes.error : new Error('Claim failed');
    }

    const claimQueryRes = await db.query(claimRes.value.sql, claimRes.value.values);
    let claimRows: readonly Record<string, unknown>[];
    if (Array.isArray(claimQueryRes)) {
      claimRows = claimQueryRes;
    } else if (
      claimQueryRes &&
      typeof claimQueryRes === 'object' &&
      'rows' in claimQueryRes &&
      Array.isArray(claimQueryRes.rows)
    ) {
      claimRows = claimQueryRes.rows;
    } else {
      claimRows = [];
    }

    if (claimRows.length > 0) {
      // 5. First time: invoke handler in same transaction
      const dispatchedEvent: InboxIncomingEvent<TPayload> = deepFreeze({
        ...ev,
        idempotencyKey,
        eventType,
        payload: payload as TPayload,
        content: payload as TPayload,
        db,
        client: db,
      });

      let handlerFailed = false;
      let handlerError: unknown = undefined;

      try {
        const handlerResult = await handler(dispatchedEvent, db);
        if (
          handlerResult !== null &&
          typeof handlerResult === 'object' &&
          (('ok' in handlerResult && (handlerResult as { ok?: unknown }).ok === false) ||
           ('success' in handlerResult && (handlerResult as { success?: unknown }).success === false))
        ) {
          handlerFailed = true;
          handlerError = (handlerResult as { error?: unknown }).error ?? handlerResult;
        } else if (handlerResult instanceof Error) {
          handlerFailed = true;
          handlerError = handlerResult;
        }
      } catch (err) {
        handlerFailed = true;
        handlerError = err;
      }

      if (handlerFailed) {
        await db.query('ROLLBACK');
        return deepFreeze({
          outcome: 'failed',
          status: 'failed',
          idempotencyKey,
          ok: false,
          success: false,
          decision: 'accept',
          error: handlerError,
          errorKind: 'handler_error',
        });
      }

      await db.query('COMMIT');
      return deepFreeze({
        outcome: 'processed',
        status: 'processed',
        idempotencyKey,
        ok: true,
        success: true,
        decision: 'accept',
      });
    }

    // 6. Record already exists: lookup and resolve idempotency
    const lookupRes = buildInboxLookup({
      tenantId,
      consumer,
      idempotencyKey,
    });
    if (!lookupRes.ok) {
      throw 'error' in lookupRes ? lookupRes.error : new Error('Lookup failed');
    }

    const lookupQueryRes = await db.query(lookupRes.value.sql, lookupRes.value.values);
    let lookupRows: readonly Record<string, unknown>[];
    if (Array.isArray(lookupQueryRes)) {
      lookupRows = lookupQueryRes;
    } else if (
      lookupQueryRes &&
      typeof lookupQueryRes === 'object' &&
      'rows' in lookupQueryRes &&
      Array.isArray(lookupQueryRes.rows)
    ) {
      lookupRows = lookupQueryRes.rows;
    } else {
      lookupRows = [];
    }

    const existingRow = lookupRows[0];
    const existingRecord: IdempotencyRecord | null = existingRow
      ? {
          key: (existingRow['idempotency_key'] ?? existingRow['idempotencyKey'] ?? idempotencyKey) as IdempotencyKey,
          contentFingerprint: String(existingRow['content_fingerprint'] ?? existingRow['contentFingerprint'] ?? ''),
        }
      : null;

    const decision = resolveIdempotency(existingRecord, idempotencyKey as IdempotencyKey, payload);

    if (decision.ok && decision.value === 'replay') {
      await db.query('COMMIT');
      return deepFreeze({
        outcome: 'replay',
        status: 'replay',
        idempotencyKey,
        ok: true,
        success: true,
        decision: 'replay',
      });
    }

    await db.query('ROLLBACK');
    return deepFreeze({
      outcome: 'conflict',
      status: 'conflict',
      idempotencyKey,
      ok: false,
      success: false,
      decision: 'conflict',
      error: !decision.ok && 'error' in decision ? decision.error : undefined,
      errorKind: 'conflict',
    });
  } catch (error) {
    try {
      await db.query('ROLLBACK');
    } catch {
      // ignore rollback errors on unexpected failure
    }
    throw error;
  }
}

export const processInboxEvent = consumeInboxEvent;
export const handleInboxEvent = consumeInboxEvent;
export const receiveInboxEvent = consumeInboxEvent;
