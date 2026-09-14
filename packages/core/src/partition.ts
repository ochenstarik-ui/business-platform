/**
 * Canonical construction and parsing of outbox partition keys.
 * Format: `<tenantId>:<aggregateType>:<aggregateId>`.
 *
 * Producers must go through `derivePartitionKey` so events for the same
 * aggregate land in the same partition (ordering guarantees depend on it).
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { partitionKey, type PartitionKey } from './outbox.js';

export interface PartitionParts {
  /** Tenant identifier. */
  readonly tenantId: string;
  /** Aggregate type: 'contact', 'order', 'invoice'. */
  readonly aggregateType: string;
  /** Aggregate identifier, usually a ULID. */
  readonly aggregateId: string;
}

const PART_MAX_LEN = 128;
const PART_CHARSET = /^[A-Za-z0-9_.-]+$/;

const PART_FIELDS = ['tenantId', 'aggregateType', 'aggregateId'] as const;
type PartField = (typeof PART_FIELDS)[number];

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

/**
 * A part is valid when it is a non-empty string with no leading/trailing
 * whitespace, length ≤ 128, charset [A-Za-z0-9_.-], and no colon.
 * Colon is already excluded by the charset; checked implicitly.
 */
function isValidPart(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= PART_MAX_LEN &&
    value === value.trim() &&
    PART_CHARSET.test(value)
  );
}

function readPart(
  obj: Record<string, unknown>,
  field: PartField,
): Result<string, ValidationError> {
  const value = Object.prototype.hasOwnProperty.call(obj, field)
    ? obj[field]
    : undefined;
  if (!isValidPart(value)) {
    return fail(field, 'invalid_value');
  }
  return ok(value);
}

export function derivePartitionKey(
  parts: unknown,
): Result<PartitionKey, ValidationError> {
  if (parts === null || typeof parts !== 'object' || Array.isArray(parts)) {
    return fail('parts', 'invalid_type');
  }

  const obj = parts as Record<string, unknown>;

  const tenantId = readPart(obj, 'tenantId');
  if (!tenantId.ok) return tenantId;

  const aggregateType = readPart(obj, 'aggregateType');
  if (!aggregateType.ok) return aggregateType;

  const aggregateId = readPart(obj, 'aggregateId');
  if (!aggregateId.ok) return aggregateId;

  // aggregateType is lowercased on assembly only; IDs stay case-sensitive.
  const assembled = `${tenantId.value}:${aggregateType.value.toLowerCase()}:${aggregateId.value}`;

  try {
    return ok(partitionKey(assembled));
  } catch (caught) {
    if (caught instanceof ValidationError) {
      return err(caught);
    }
    throw caught;
  }
}

/** Parse a partition key back into parts — for diagnostics and admin UI. */
export function parsePartitionKey(
  key: unknown,
): Result<PartitionParts, ValidationError> {
  if (typeof key !== 'string') {
    return fail('key', 'invalid_format');
  }

  const segments = key.split(':');
  if (segments.length !== 3) {
    return fail('key', 'invalid_format');
  }

  const [tenantId, aggregateType, aggregateId] = segments;
  if (!isValidPart(tenantId) || !isValidPart(aggregateType) || !isValidPart(aggregateId)) {
    return fail('key', 'invalid_format');
  }

  return ok({ tenantId, aggregateType, aggregateId });
}
