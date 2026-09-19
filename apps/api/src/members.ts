import { Buffer } from 'node:buffer';
import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  assertUlid,
  buildPage,
  canAssignRole,
  filterBy,
  generateUlid,
  isOrganizationRole,
  NotFoundError,
  ORGANIZATION_ROLES,
  planMembershipRemoval,
  sortBy,
  ValidationError,
  type Cursor,
  type FilterOperator,
  type FilterSpec,
  type OrganizationMember,
  type OrganizationRole,
  type Page,
  type RandomBytes,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import { decodeCursor, unwrapPage } from './paging-unwrap.js';
import { getRequestContext, type RequestContext } from './request-context.js';
import { mapRow, mapRows, rowsFrom } from './row-mapper.js';
import { ApplicationTransaction } from './transaction.js';

import {
  PERMISSION_MEMBERS_READ,
  PERMISSION_MEMBERS_WRITE,
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
} from './permissions.js';

export const READ_MEMBERS = {
  anyOf: [PERMISSION_MEMBERS_READ, PERMISSION_ORGANIZATION_READ],
} as const;

export const WRITE_MEMBERS = {
  anyOf: [PERMISSION_MEMBERS_WRITE, PERMISSION_ORGANIZATION_WRITE],
} as const;

export const MEMBER_PERMISSIONS = {
  read: READ_MEMBERS,
  write: WRITE_MEMBERS,
} as const;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export const MEMBER_FIELDS = ['id', 'email', 'role', 'joined_at', 'created_at'] as const;

export type MemberField = (typeof MEMBER_FIELDS)[number];

/** `role` is the name of a row in the tenant's roles table: a built-in one or one the owner created. */
export type Member = Readonly<{
  id: Ulid;
  email: string;
  role: string;
  joined_at: string;
  created_at?: string;
}>;

export type ChangeMemberRoleInput = Readonly<{
  id?: string;
  member_id?: string;
  role: string;
  [key: string]: unknown;
}>;

export type RemoveMemberInput = Readonly<{
  id?: string;
  member_id?: string;
  [key: string]: unknown;
}>;

export type MemberListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<MemberField>;
  filter?: FilterSpec<MemberField>;
}>;

type MemberDbRow = Readonly<{
  id: string;
  email: string;
  user_created_at?: Date | string;
  joined_at?: Date | string;
  created_at?: Date | string;
  role: string;
}>;

const SQL_FIELDS: Readonly<Record<MemberField, string>> = {
  id: 'u.id',
  email: 'u.email',
  role: 'r.name',
  joined_at: 'ur.created_at',
  created_at: 'u.created_at',
};

const TEXT_FIELDS = new Set<MemberField>(['id', 'email', 'role']);
const FILTER_OPERATORS = new Set<FilterOperator>([
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'contains',
]);

/**
 * Every role this tenant has, built-in or owner-created. The core ranks a name outside the
 * built-in four only when it is listed here, so both assigning and removing a member read the
 * same list from the same place (FND-API-77).
 */
async function tenantRoles(
  client: { query: (sql: string, params: readonly unknown[]) => Promise<unknown> },
  tenantId: string,
): Promise<readonly { id: string; name: string }[]> {
  return rowsFrom<{ id: string; name: string }>(
    await client.query(`SELECT id, name FROM roles WHERE tenant_id = $1`, [tenantId]),
  );
}

function isMemberField(value: string): value is MemberField {
  return (MEMBER_FIELDS as readonly string[]).includes(value);
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

function memberFromRow(row: {
  id: string;
  email: string;
  role: string;
  joined_at?: Date | string;
  user_created_at?: Date | string;
  created_at?: Date | string;
}): Member {
  const joinedTime = row.joined_at ?? row.user_created_at ?? row.created_at ?? new Date();
  return {
    id: assertUlid(row.id),
    email: row.email,
    role: row.role,
    joined_at: timestamp(joinedTime),
  };
}

/**
 * The actor's role as the tenant's roles table names it: the most senior built-in role held, or
 * else the tenant-created role held. Permissions are consulted only when the context carries no
 * role names at all.
 */
export function resolveActorRole(context: RequestContext): string | undefined {
  if (Array.isArray(context.roles) && context.roles.length > 0) {
    const orgRoles = context.roles.filter(isOrganizationRole);
    for (const role of ORGANIZATION_ROLES) {
      if (orgRoles.includes(role)) {
        return role;
      }
    }
    return context.roles[0];
  }
  if (Array.isArray(context.permissions)) {
    if (context.permissions.some((p) => p === 'role:owner' || p === 'owner')) {
      return 'owner';
    }
    if (context.permissions.some((p) => p === 'role:admin' || p === 'admin')) {
      return 'admin';
    }
    if (
      context.permissions.some(
        (p) => p === 'organization:write' || p === 'invites:write' || p === 'members:write',
      )
    ) {
      return 'admin';
    }
    if (context.permissions.some((p) => p === 'role:member' || p === 'member')) {
      return 'member';
    }
    if (context.permissions.some((p) => p === 'role:guest' || p === 'guest')) {
      return 'guest';
    }
  }
  return undefined;
}

function appendFilter(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<MemberField>,
): void {
  const column = SQL_FIELDS[filter.field];
  const add = (value: unknown): string => {
    parameters.push(value);
    return `$${parameters.length}`;
  };
  if (filter.op === 'in') {
    const values = String(filter.value)
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (values.length === 0) throw validation('filter_value', 'invalid_list');
    clauses.push(`${column}::text = ANY(${add(values)}::text[])`);
    return;
  }
  if (filter.op === 'contains') {
    const escaped = String(filter.value).replace(/[\\%_]/g, '\\$&');
    clauses.push(`${column} ILIKE ${add(`%${escaped}%`)} ESCAPE '\\'`);
    return;
  }
  const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;
  clauses.push(`${column}::text ${operators[filter.op]} ${add(String(filter.value))}`);
}

export function parseMemberListOptions(parameters: URLSearchParams): MemberListOptions {
  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'id';
  if (!isMemberField(sortField)) throw validation('sort', 'field_not_allowed');
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }
  const filterField = parameters.get('filter_field');
  const filterOperator = parameters.get('filter_op');
  const filterValue = parameters.get('filter_value');
  let filter: FilterSpec<MemberField> | undefined;
  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || !isMemberField(filterField)) {
      throw validation('filter_field', 'field_not_allowed');
    }
    if (filterOperator === null || !FILTER_OPERATORS.has(filterOperator as FilterOperator)) {
      throw validation('filter_op', 'operator_not_allowed');
    }
    if (filterValue === null) throw validation('filter_value', 'required');
    const operator = filterOperator as FilterOperator;
    if (operator === 'contains' && !TEXT_FIELDS.has(filterField)) {
      throw validation('filter_op', 'operator_not_allowed_for_field');
    }
    filter = filterBy(filterField, operator, filterValue);
  }
  const query = parameters.get('query')?.trim();
  const page = parameters.get('page');
  if (page !== null && page !== '1') throw validation('page', 'cursor_required');
  return {
    limit: positiveLimit(parameters.get('limit') ?? parameters.get('per_page')),
    sort: sortBy(sortField, direction as SortDirection),
    ...(cursorValue === null ? {} : { cursor: cursorValue as Cursor }),
    ...(query === undefined || query === '' ? {} : { query }),
    ...(filter === undefined ? {} : { filter }),
  };
}

export class MembersService {
  private readonly audited: AuthorizedActionExecutor;
  private readonly cursorSecret: string;
  private readonly createId: () => Ulid;
  private readonly randomBytes: RandomBytes;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    cursorSecretOrCreateId: string | (() => Ulid) = process.env.MEMBER_CURSOR_SECRET ??
      process.env.INVITE_CURSOR_SECRET ??
      '0'.repeat(32),
    createIdOrRandomBytes?: (() => Ulid) | RandomBytes,
    randomBytes?: RandomBytes,
  ) {
    let resolvedCursorSecret: string;
    let resolvedCreateId: () => Ulid;
    let resolvedRandomBytes: RandomBytes;

    if (typeof cursorSecretOrCreateId === 'function') {
      resolvedCreateId = cursorSecretOrCreateId;
      resolvedCursorSecret =
        process.env.MEMBER_CURSOR_SECRET ?? process.env.INVITE_CURSOR_SECRET ?? '0'.repeat(32);
      resolvedRandomBytes =
        typeof createIdOrRandomBytes === 'function' && createIdOrRandomBytes.length === 1
          ? (createIdOrRandomBytes as RandomBytes)
          : (size: number) => cryptoRandomBytes(size);
    } else {
      resolvedCursorSecret = cursorSecretOrCreateId;
      resolvedCreateId =
        typeof createIdOrRandomBytes === 'function'
          ? (createIdOrRandomBytes as () => Ulid)
          : generateUlid;
      resolvedRandomBytes = randomBytes ?? ((size: number) => cryptoRandomBytes(size));
    }

    if (
      typeof resolvedCursorSecret !== 'string' ||
      Buffer.byteLength(resolvedCursorSecret, 'utf8') < 32
    ) {
      throw new Error('MEMBER_CURSOR_SECRET must be at least 32 bytes');
    }

    this.cursorSecret = resolvedCursorSecret;
    this.createId = resolvedCreateId;
    this.randomBytes = resolvedRandomBytes;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: MemberListOptions): Promise<Page<Member>> {
    const context = getRequestContext();
    requirePermission(context, READ_MEMBERS);
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    return this.transaction.execute(async (client) => {
      const clauses: string[] = ['u.tenant_id = $1', 'u.deleted_at IS NULL'];
      const parameters: unknown[] = [context.tenantId];

      if (options.query !== undefined) {
        parameters.push(`%${options.query.replace(/[\\%_]/g, '\\$&')}%`);
        clauses.push(`u.email ILIKE $${parameters.length} ESCAPE '\\'`);
      }

      if (options.filter !== undefined) {
        appendFilter(clauses, parameters, options.filter);
      }

      const expression = SQL_FIELDS[options.sort.field];
      if (cursorId !== undefined) {
        const anchorRows = rowsFrom<MemberDbRow>(
          await client.query(
            `SELECT u.id, u.email, u.created_at AS user_created_at, ur.created_at AS joined_at, r.name AS role
             FROM users u
             JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
             JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
             WHERE u.tenant_id = $1 AND u.id = $2 AND u.deleted_at IS NULL`,
            [context.tenantId, cursorId],
          ),
        );
        const anchor = anchorRows[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        const anchorMember = mapRow(anchor, (r) => memberFromRow(r));
        const anchorValue =
          options.sort.field === 'joined_at'
            ? (anchor.joined_at ?? anchor.user_created_at)
            : options.sort.field === 'created_at'
              ? (anchor.user_created_at ?? anchor.joined_at)
              : anchorMember[options.sort.field as keyof Member];

        parameters.push(anchorValue);
        const valueParameter = `$${parameters.length}`;
        parameters.push(cursorId);
        const idParameter = `$${parameters.length}`;
        const comparator = options.sort.direction === 'asc' ? '>' : '<';
        clauses.push(`(${expression}, u.id) ${comparator} (${valueParameter}, ${idParameter})`);
      }

      parameters.push(options.limit + 1);
      const rows = rowsFrom<MemberDbRow>(
        await client.query(
          `SELECT u.id, u.email, u.created_at AS user_created_at, ur.created_at AS joined_at, r.name AS role
           FROM users u
           JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
           JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${expression} ${options.sort.direction}, u.id ${options.sort.direction}
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );

      const mapped = mapRows(rows, (r) => memberFromRow(r));
      const page = unwrapPage(
        buildPage(mapped.items, options.limit, (member) => member.id, this.cursorSecret),
      );
      return Object.freeze({
        ...page,
        skippedCount: mapped.skippedCount,
        skippedReasons: mapped.skippedReasons,
      });
    });
  }

  public async listMembers(options: MemberListOptions): Promise<Page<Member>> {
    return this.list(options);
  }

  public async get(id: string): Promise<Member> {
    const context = getRequestContext();
    requirePermission(context, READ_MEMBERS);
    const memberId = assertUlid(id);

    return this.transaction.execute(async (client) => {
      const rows = rowsFrom<MemberDbRow>(
        await client.query(
          `SELECT u.id, u.email, u.created_at AS user_created_at, ur.created_at AS joined_at, r.name AS role
           FROM users u
           JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
           JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
           WHERE u.tenant_id = $1 AND u.id = $2 AND u.deleted_at IS NULL`,
          [context.tenantId, memberId],
        ),
      );
      const row = rows[0];
      if (row === undefined) {
        throw new NotFoundError();
      }
      return mapRow(row, (r) => memberFromRow(r));
    });
  }

  public async getMember(id: string): Promise<Member> {
    return this.get(id);
  }

  public async assignRole(idOrInput: unknown, maybeInput?: unknown): Promise<Member> {
    const context = getRequestContext();
    requirePermission(context, WRITE_MEMBERS);
    let rawId: unknown;
    let rawRole: unknown;

    if (typeof idOrInput === 'string') {
      rawId = idOrInput;
      if (typeof maybeInput === 'string') {
        rawRole = maybeInput;
      } else if (
        typeof maybeInput === 'object' &&
        maybeInput !== null &&
        !Array.isArray(maybeInput)
      ) {
        const obj = maybeInput as Record<string, unknown>;
        rawRole = obj.role ?? obj.new_role;
      }
    } else if (typeof idOrInput === 'object' && idOrInput !== null && !Array.isArray(idOrInput)) {
      const obj = idOrInput as Record<string, unknown>;
      rawId = obj.id ?? obj.member_id ?? obj.user_id;
      rawRole = obj.role ?? obj.new_role;
      if (
        rawRole === undefined &&
        typeof maybeInput === 'object' &&
        maybeInput !== null &&
        !Array.isArray(maybeInput)
      ) {
        const mObj = maybeInput as Record<string, unknown>;
        rawRole = mObj.role ?? mObj.new_role;
      }
    }

    if (
      rawId === undefined &&
      typeof maybeInput === 'object' &&
      maybeInput !== null &&
      !Array.isArray(maybeInput)
    ) {
      const mObj = maybeInput as Record<string, unknown>;
      rawId = mObj.id ?? mObj.member_id ?? mObj.user_id;
    }

    if (typeof rawId !== 'string' || rawId === '') {
      throw validation('id', 'required');
    }
    const memberId = assertUlid(rawId);

    if (typeof rawRole !== 'string' || rawRole === '') {
      throw validation('role', 'required');
    }
    const targetNewRole = rawRole;

    let targetCurrentRole: string | undefined;

    return await this.audited.execute(
      WRITE_MEMBERS,
      {
        action: 'member.role_assigned',
        targetType: 'member',
        targetId: memberId,
        payload: (member: Member) => ({
          changes: [
            {
              field: 'role',
              from: targetCurrentRole,
              to: member.role,
            },
          ],
        }),
      },
      async (client) => {
        const rows = rowsFrom<MemberDbRow & { role_id: string }>(
          await client.query(
            `SELECT u.id, u.email, u.created_at AS user_created_at, ur.created_at AS joined_at, ur.role_id, r.name AS role
             FROM users u
             JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
             JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
             WHERE u.tenant_id = $1 AND u.id = $2 AND u.deleted_at IS NULL
             FOR UPDATE`,
            [context.tenantId, memberId],
          ),
        );
        const row = rows[0];
        if (row === undefined) {
          throw new NotFoundError();
        }
        targetCurrentRole = row.role;

        const actorRole = resolveActorRole(context);

        const roles = await tenantRoles(client, context.tenantId);

        const assignResult = canAssignRole(
          actorRole,
          row.role,
          targetNewRole,
          roles.map((role) => role.name),
        );
        if (!assignResult.ok) {
          throw assignResult.error;
        }

        const newRoleRow = roles.find((role) => role.name === targetNewRole);
        if (newRoleRow === undefined) {
          throw validation('role', 'not_found');
        }

        await client.query(
          `UPDATE user_roles
           SET role_id = $3
           WHERE tenant_id = $1 AND user_id = $2`,
          [context.tenantId, memberId, newRoleRow.id],
        );

        await client.query(
          `UPDATE users
           SET updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1 AND id = $2`,
          [context.tenantId, memberId],
        );

        return memberFromRow({
          ...row,
          role: targetNewRole,
        });
      },
    );
  }

  public async changeRole(idOrInput: unknown, maybeInput?: unknown): Promise<Member> {
    return this.assignRole(idOrInput, maybeInput);
  }

  public async removeMember(idOrInput: unknown, maybeInput?: unknown): Promise<unknown> {
    const context = getRequestContext();
    requirePermission(context, WRITE_MEMBERS);
    let rawId: unknown;
    if (typeof idOrInput === 'string') {
      rawId = idOrInput;
    } else if (typeof idOrInput === 'object' && idOrInput !== null && !Array.isArray(idOrInput)) {
      const obj = idOrInput as Record<string, unknown>;
      rawId = obj.id ?? obj.member_id ?? obj.user_id;
    }

    if (
      rawId === undefined &&
      typeof maybeInput === 'object' &&
      maybeInput !== null &&
      !Array.isArray(maybeInput)
    ) {
      const mObj = maybeInput as Record<string, unknown>;
      rawId = mObj.id ?? mObj.member_id ?? mObj.user_id;
    }

    if (typeof rawId !== 'string' || rawId === '') {
      throw validation('id', 'required');
    }
    const memberId = assertUlid(rawId);

    return await this.audited.execute(
      WRITE_MEMBERS,
      {
        action: 'member.removed',
        targetType: 'member',
        targetId: memberId,
        payload: {
          cause: 'removed_by_admin',
        },
      },
      async (client) => {
        const memberRows = rowsFrom<MemberDbRow>(
          await client.query(
            `SELECT u.id, u.email, u.created_at AS user_created_at, ur.created_at AS joined_at, r.name AS role
             FROM users u
             JOIN user_roles ur ON ur.tenant_id = u.tenant_id AND ur.user_id = u.id
             JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
             WHERE u.tenant_id = $1 AND u.deleted_at IS NULL
             FOR UPDATE`,
            [context.tenantId],
          ),
        );

        const actorRole = resolveActorRole(context);

        const members: OrganizationMember[] = [
          ...mapRows(memberRows, (r) => ({
            userId: r.id,
            role: (r.id === context.userId && actorRole !== undefined
              ? actorRole
              : r.role) as OrganizationRole,
            active: true,
            mfaEnabled: false,
          })).items,
        ];

        const roles = await tenantRoles(client, context.tenantId);

        const planResult = planMembershipRemoval(
          {
            members,
            actorUserId: context.userId,
            targetUserId: memberId,
            cause: 'removed_by_admin',
          },
          roles.map((role) => role.name),
        );
        if (!planResult.ok) {
          throw planResult.error;
        }

        const targetRow = memberRows.find((r) => r.id === memberId);

        await client.query(
          `DELETE FROM user_roles
           WHERE tenant_id = $1 AND user_id = $2`,
          [context.tenantId, memberId],
        );

        await client.query(
          `UPDATE users
           SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1 AND id = $2`,
          [context.tenantId, memberId],
        );

        const removedMember = targetRow ? memberFromRow(targetRow) : undefined;

        return {
          ...planResult.value,
          id: memberId,
          member: removedMember,
        };
      },
    );
  }

  public async remove(idOrInput: unknown, maybeInput?: unknown): Promise<unknown> {
    return this.removeMember(idOrInput, maybeInput);
  }
}
