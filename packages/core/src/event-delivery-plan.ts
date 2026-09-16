/**
 * Plan event delivery records across consumers.
 * Pure — callers inject `idFactory`; no Date.now() / crypto.randomUUID() / env.
 */

import { ValidationError } from './errors.js';
import { type DeliveryRecord } from './outbox.js';
import { type Result } from './result.js';

export function planEventDelivery(
  event: unknown,
  consumers: unknown,
  idFactory: () => string,
): Result<readonly DeliveryRecord[], ValidationError> {
  void event;
  void consumers;
  void idFactory;
  throw new Error('не реализовано');
}
