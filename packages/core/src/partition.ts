/**
 * Canonical construction and parsing of outbox partition keys.
 * Format: `<tenantId>:<aggregateType>:<aggregateId>`.
 */

import { ValidationError } from './errors.js';
import { err, type Result } from './result.js';
import { type PartitionKey } from './outbox.js';

export interface PartitionParts {
  /** Tenant identifier. */
  readonly tenantId: string;
  /** Aggregate type: 'contact', 'order', 'invoice'. */
  readonly aggregateType: string;
  /** Aggregate identifier, usually a ULID. */
  readonly aggregateId: string;
}

export function derivePartitionKey(
  _parts: unknown,
): Result<PartitionKey, ValidationError> {
  return err(new ValidationError({ field: 'parts', reason: 'not_implemented' }));
}

/** Parse a partition key back into parts — for diagnostics and admin UI. */
export function parsePartitionKey(
  _key: unknown,
): Result<PartitionParts, ValidationError> {
  return err(new ValidationError({ field: 'key', reason: 'not_implemented' }));
}
