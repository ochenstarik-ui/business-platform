import {
  assertUlid,
  buildFieldHistory,
  createDomainEvent,
  decodeCursor,
  encodeCursor,
  permission,
  ValidationError,
  type Cursor,
  type FieldHistoryEntry,
  type Page,
  type Result,
  type Ulid,
} from '@krona/core';

import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction } from './transaction.js';

const READ_HISTORY = permission('contacts:read');
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export type HistoryEntityType = 'contact' | 'company';

export type HistoryListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
}>;

type AuditLogRow = Readonly<{
  id: string;
  tenant_id: string;
  actor_user_id: string;
  action: string;
  target_type: string;
  target_id: string;
  request_id: string;
  payload: unknown;
  occurred_at: Date | string;
}>;

const SENSITIVE_FIELDS: Readonly<Record<HistoryEntityType, readonly string[]>> = {
  contact: ['email', 'phone', 'custom_fields'],
  company: ['tax_number', 'custom_fields'],
};

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

function rowsFrom(result: unknown): readonly AuditLogRow[] {
  return (result as QueryResult<AuditLogRow>).rows;
}

function eventPayload(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw validation('audit_log.payload', 'invalid_object');
  }
  return value as Readonly<Record<string, unknown>>;
}

function occurredAt(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw validation('audit_log.occurred_at', 'invalid_instant');
  return date;
}

export function parseHistoryListOptions(parameters: URLSearchParams): HistoryListOptions {
  const cursor = parameters.get('cursor');
  const page = parameters.get('page');
  if (page !== null && page !== '1') throw validation('page', 'cursor_required');
  return {
    limit: positiveLimit(parameters.get('limit') ?? parameters.get('per_page')),
    ...(cursor === null ? {} : { cursor: cursor as Cursor }),
  };
}

function unwrapCursor(cursorResult: Result<Cursor, ValidationError>): Cursor {
  if (!cursorResult.ok) {
    const details = (cursorResult.error.details ?? {}) as Record<string, unknown>;
    const field = (cursorResult.error as unknown as Record<string, unknown>).field ?? details.field;
    const reason =
      (cursorResult.error as unknown as Record<string, unknown>).reason ?? details.reason;
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'paging_failed',
        ...(field !== undefined ? { field } : {}),
        ...(reason !== undefined ? { reason } : {}),
      }),
    );
    throw new Error('paging_failed');
  }
  return cursorResult.value;
}

/** Reads tenant-scoped audit events and delegates field-history folding to @krona/core. */
export class HistoryService {
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly cursorSecret: string,
  ) {
    if (Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('HISTORY_CURSOR_SECRET must be at least 32 bytes');
    }
  }

  public async list(
    entityType: HistoryEntityType,
    entityIdValue: string,
    options: HistoryListOptions,
  ): Promise<Page<FieldHistoryEntry>> {
    requirePermission(getRequestContext(), READ_HISTORY);
    const entityId = assertUlid(entityIdValue);
    const cursorId = this.decodeCursor(options.cursor);
    const context = getRequestContext();

    return this.transaction.execute(async (client) => {
      const parameters: unknown[] = [context.tenantId, entityType, entityId];
      let cursorClause = '';
      if (cursorId !== undefined) {
        const anchor = rowsFrom(
          await client.query(
            `SELECT id, tenant_id, actor_user_id, action, target_type, target_id,
                    request_id, payload, occurred_at
             FROM audit_log
             WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3 AND id = $4`,
            [...parameters, cursorId],
          ),
        )[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        parameters.push(anchor.occurred_at, cursorId);
        cursorClause = ` AND (occurred_at, id) < ($4, $5)`;
      }

      parameters.push(options.limit + 1);
      const rows = rowsFrom(
        await client.query(
          `SELECT id, tenant_id, actor_user_id, action, target_type, target_id,
                  request_id, payload, occurred_at
           FROM audit_log
           WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3${cursorClause}
           ORDER BY occurred_at DESC, id DESC
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );
      const hasMore = rows.length > options.limit;
      const pageRows = hasMore ? rows.slice(0, options.limit) : rows;
      const events = pageRows.map((row) => {
        const event = createDomainEvent({
          id: assertUlid(row.id),
          type: row.action,
          tenantId: assertUlid(row.tenant_id),
          actorId: assertUlid(row.actor_user_id),
          occurredAt: occurredAt(row.occurred_at),
          requestId: row.request_id,
          schemaVersion: 1,
          payload: eventPayload(row.payload),
        });
        if (!event.ok) throw event.error;
        return event.value;
      });
      const history = buildFieldHistory(events, {
        sensitiveFields: SENSITIVE_FIELDS[entityType],
      });
      if (!history.ok) throw history.error;
      const items = [...history.value].sort((left, right) => {
        const byTime = right.occurredAt.getTime() - left.occurredAt.getTime();
        if (byTime !== 0) return byTime;
        if (left.eventId !== right.eventId) return left.eventId < right.eventId ? 1 : -1;
        return left.field.localeCompare(right.field);
      });
      const last = pageRows.at(-1);
      return {
        items,
        hasMore,
        nextCursor:
          hasMore && last !== undefined
            ? unwrapCursor(encodeCursor(last.id as Ulid, this.cursorSecret))
            : null,
      };
    });
  }

  private decodeCursor(cursor: Cursor | undefined): Ulid | undefined {
    if (cursor === undefined) return undefined;
    const decoded = decodeCursor(cursor, this.cursorSecret);
    if (!decoded.ok) throw decoded.error;
    return decoded.value;
  }
}
