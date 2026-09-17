import {
  type Result,
  type ValidationError,
} from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';

export const INBOX_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'consumer',
  'idempotency_key',
  'event_type',
  'content_fingerprint',
  'processed_at',
] as const);

export interface InboxClaimSpec {
  readonly tenantId: string;
  readonly consumer: string;
  readonly idempotencyKey: string;
  readonly contentFingerprint?: string;
  readonly eventType?: string;
  readonly id?: string;
  readonly processedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface InboxLookupSpec {
  readonly tenantId: string;
  readonly consumer: string;
  readonly idempotencyKey: string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly [key: string]: unknown;
}

export function buildInboxClaim(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildInboxLookup(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
