/**
 * Plan event delivery records across consumers.
 * Pure — callers inject `idFactory`; no Date.now() / crypto.randomUUID() / env.
 */

import { ValidationError } from './errors.js';
import {
  createDeliveryRecord,
  partitionKey,
  type DeliveryRecord,
} from './outbox.js';
import { err, ok, type Result } from './result.js';
import { isUlid, type Ulid } from './ulid.js';

export function planEventDelivery(
  event: unknown,
  consumers: unknown,
  idFactory: () => string,
): Result<readonly DeliveryRecord[], ValidationError> {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_type' }));
  }

  const ev = event as Record<string, unknown>;

  if (
    ev.id === undefined ||
    ev.id === null ||
    typeof ev.type !== 'string' ||
    ev.type.trim().length === 0 ||
    typeof ev.tenantId !== 'string' ||
    ev.tenantId.trim().length === 0
  ) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_type' }));
  }

  if (typeof ev.id !== 'string' || !isUlid(ev.id)) {
    return err(new ValidationError({ field: 'event.id', reason: 'invalid_ulid' }));
  }

  if (!Array.isArray(consumers)) {
    return err(new ValidationError({ field: 'consumers', reason: 'invalid_type' }));
  }

  if (consumers.length === 0) {
    return ok(Object.freeze([]));
  }

  const seenConsumers = new Set<string>();
  const validatedConsumers: string[] = [];

  for (const c of consumers) {
    if (typeof c !== 'string' || c.trim().length === 0) {
      return err(new ValidationError({ field: 'consumers', reason: 'invalid_consumer' }));
    }
    if (seenConsumers.has(c)) {
      return err(new ValidationError({ field: 'consumers', reason: 'duplicate_consumer' }));
    }
    seenConsumers.add(c);
    validatedConsumers.push(c);
  }

  if (typeof idFactory !== 'function') {
    return err(new ValidationError({ field: 'idFactory', reason: 'invalid_type' }));
  }

  const records: DeliveryRecord[] = [];

  for (const consumer of validatedConsumers) {
    let recordId: unknown;
    try {
      recordId = idFactory();
    } catch {
      return err(new ValidationError({ field: 'id', reason: 'invalid_ulid' }));
    }

    if (typeof recordId !== 'string' || !isUlid(recordId)) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_ulid' }));
    }

    const key = partitionKey(`${ev.tenantId as string}:${consumer}`);

    const recordResult = createDeliveryRecord({
      id: recordId as Ulid,
      eventId: ev.id as Ulid,
      partitionKey: key,
    });

    if (!recordResult.ok) {
      return recordResult;
    }

    records.push(Object.freeze(recordResult.value));
  }

  return ok(Object.freeze(records));
}
