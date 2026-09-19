import {
  assertUlid,
  buildFieldHistory,
  createDomainEvent,
  encodeCursor,
  ValidationError,
  type Cursor,
  type FieldHistoryEntry,
  type Page,
} from '@krona/core';

import { requirePermission } from './authorization.js';
import { decodeCursor, unwrapCursor } from './paging-unwrap.js';
import { getRequestContext } from './request-context.js';
import { mapRows, rowsFrom } from './row-mapper.js';
import { ApplicationTransaction } from './transaction.js';
import { PERMISSION_CONTACTS_READ } from './permissions.js';

const READ_HISTORY = PERMISSION_CONTACTS_READ;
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
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    const context = getRequestContext();

    return this.transaction.execute(async (client) => {
      const parameters: unknown[] = [context.tenantId, entityType, entityId];
      let cursorClause = '';
      if (cursorId !== undefined) {
        const anchor = rowsFrom<AuditLogRow>(
          await client.query(
            `SELECT id, tenant_id, actor_user_id, action, target_type, target_id,
                    request_id, payload, occurred_at
             FROM audit_log
             WHERE tenant_id = $1 AND target_type = $2 AND target_id = $3 AND id = $4`,
            [...parameters, cursorId],
          ),
        )[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        parameters.push(anchor.occurred_at, assertUlid(anchor.id));
        cursorClause = ` AND (occurred_at, id) < ($4, $5)`;
      }

      parameters.push(options.limit + 1);
      const rows = rowsFrom<AuditLogRow>(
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
      for (const row of pageRows) {
        assertUlid(row.id);
      }
      const mapped = mapRows(pageRows, (row) => {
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
      const history = buildFieldHistory(mapped.items, {
        sensitiveFields: SENSITIVE_FIELDS[entityType],
      });
      if (!history.ok) throw history.error;
      const items = [...history.value].sort((left, right) => {
        const byTime = right.occurredAt.getTime() - left.occurredAt.getTime();
        if (byTime !== 0) return byTime;
        if (left.eventId !== right.eventId) return left.eventId < right.eventId ? 1 : -1;
        if (left.field < right.field) return -1;
        if (left.field > right.field) return 1;
        return 0;
      });
      const last = pageRows.at(-1);
      return Object.freeze({
        items,
        hasMore,
        nextCursor:
          hasMore && last !== undefined
            ? unwrapCursor(encodeCursor(assertUlid(last.id), this.cursorSecret))
            : null,
        skippedCount: mapped.skippedCount,
        skippedReasons: mapped.skippedReasons,
      });
    });
  }
}
