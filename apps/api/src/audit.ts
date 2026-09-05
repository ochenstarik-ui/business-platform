import {
  assertUlid,
  FIELD_ABSENT,
  fieldPresenceEquals,
  fieldValue,
  generateUlid,
  type FieldChangeInput,
  type PermissionRequirement,
  type Ulid,
} from '@krona/core';

import { requirePermission } from './authorization.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

export type AuditPayload = Readonly<Record<string, unknown>>;

export type AuditTarget<T = unknown> = Readonly<{
  action: string;
  targetType: string;
  targetId: Ulid;
  payload?: AuditPayload | ((result: T) => AuditPayload);
}>;

type AuditIdFactory = () => Ulid;

function requiredLabel(value: string, field: string): string {
  const label = value.trim();
  if (label.length === 0 || label.length > 100) {
    throw new Error(`${field} must contain 1-100 characters`);
  }
  return label;
}

/** Builds core-compatible field changes without collapsing or redacting them. */
export function auditFieldChanges(
  before: Readonly<Record<string, unknown>> | undefined,
  after: Readonly<Record<string, unknown>> | undefined,
  fields: readonly string[],
): readonly FieldChangeInput[] {
  const changes: FieldChangeInput[] = [];
  for (const field of fields) {
    const from =
      before !== undefined && Object.prototype.hasOwnProperty.call(before, field)
        ? fieldValue(before[field])
        : FIELD_ABSENT;
    const to =
      after !== undefined && Object.prototype.hasOwnProperty.call(after, field)
        ? fieldValue(after[field])
        : FIELD_ABSENT;
    if (!fieldPresenceEquals(from, to)) changes.push({ field, from, to });
  }
  return changes;
}

/** Authorizes, mutates, and appends its audit record within one transaction. */
export class AuthorizedActionExecutor {
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly createAuditId: AuditIdFactory = generateUlid,
  ) {}

  public async execute<T>(
    requirement: PermissionRequirement,
    target: AuditTarget<T>,
    action: (client: SqlClient) => Promise<T>,
  ): Promise<T> {
    const context = getRequestContext();
    requirePermission(context, requirement);

    const auditAction = requiredLabel(target.action, 'action');
    const targetType = requiredLabel(target.targetType, 'targetType');
    const targetId = assertUlid(target.targetId);

    return this.transaction.execute(async (client) => {
      const result = await action(client);
      const payload =
        typeof target.payload === 'function' ? target.payload(result) : (target.payload ?? {});
      await client.query(
        `INSERT INTO audit_log
           (id, tenant_id, actor_user_id, action, target_type, target_id, request_id, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          this.createAuditId(),
          context.tenantId,
          context.userId,
          auditAction,
          targetType,
          targetId,
          context.requestId,
          JSON.stringify(payload),
        ],
      );
      return result;
    });
  }
}
