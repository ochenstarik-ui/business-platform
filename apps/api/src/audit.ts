import { assertUlid, generateUlid, type PermissionRequirement, type Ulid } from '@krona/core';

import { requirePermission } from './authorization.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

export type AuditTarget = Readonly<{
  action: string;
  targetType: string;
  targetId: Ulid;
}>;

type AuditIdFactory = () => Ulid;

function requiredLabel(value: string, field: string): string {
  const label = value.trim();
  if (label.length === 0 || label.length > 100) {
    throw new Error(`${field} must contain 1-100 characters`);
  }
  return label;
}

/** Authorizes, mutates, and appends its audit record within one transaction. */
export class AuthorizedActionExecutor {
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly createAuditId: AuditIdFactory = generateUlid,
  ) {}

  public async execute<T>(
    requirement: PermissionRequirement,
    target: AuditTarget,
    action: (client: SqlClient) => Promise<T>,
  ): Promise<T> {
    const context = getRequestContext();
    requirePermission(context, requirement);

    const auditAction = requiredLabel(target.action, 'action');
    const targetType = requiredLabel(target.targetType, 'targetType');
    const targetId = assertUlid(target.targetId);

    return this.transaction.execute(async (client) => {
      const result = await action(client);
      await client.query(
        `INSERT INTO audit_log
           (id, tenant_id, actor_user_id, action, target_type, target_id, request_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          this.createAuditId(),
          context.tenantId,
          context.userId,
          auditAction,
          targetType,
          targetId,
          context.requestId,
        ],
      );
      return result;
    });
  }
}
