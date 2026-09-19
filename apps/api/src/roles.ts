import { Buffer } from 'node:buffer';

import {
  assertUlid,
  buildPage,
  ConflictError,
  filterBy,
  generateUlid,
  NotFoundError,
  sortBy,
  ValidationError,
  type Cursor,
  type FilterOperator,
  type FilterSpec,
  type OrganizationRole,
  type Page,
  type Permission,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { auditFieldChanges, AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { decodeCursor, unwrapPage } from './paging-unwrap.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

import {
  ALL_API_PERMISSIONS,
  PERMISSION_MEMBERS_READ,
  PERMISSION_MEMBERS_WRITE,
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
} from './permissions.js';

export const READ_ROLES = {
  anyOf: [PERMISSION_MEMBERS_READ, PERMISSION_ORGANIZATION_READ],
} as const;

export const WRITE_ROLES = {
  anyOf: [PERMISSION_MEMBERS_WRITE, PERMISSION_ORGANIZATION_WRITE],
} as const;

export const ROLE_PERMISSIONS = {
  read: READ_ROLES,
  write: WRITE_ROLES,
} as const;

/** The tenant's creator role: it cannot be renamed, stripped of rights, or deleted. */
export const OWNER_ROLE_NAME: OrganizationRole = 'owner';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_NAME_LENGTH = 100;
const ROLE_HISTORY_FIELDS = ['name', 'permissions'] as const;

export const ROLE_FIELDS = ['id', 'name', 'created_at'] as const;

export type RoleField = (typeof ROLE_FIELDS)[number];

export type Role = Readonly<{
  id: Ulid;
  name: string;
  permissions: readonly Permission[];
  members_count: number;
  invites_count: number;
  created_at: string;
}>;

export type RoleWrite = Readonly<{
  name: string;
  permissions?: readonly string[];
}>;

export type UpdateRoleInput = Readonly<{
  id?: string;
  role_id?: string;
  name?: string;
  permissions?: readonly string[];
  [key: string]: unknown;
}>;

export type RemoveRoleInput = Readonly<{
  id?: string;
  role_id?: string;
  [key: string]: unknown;
}>;

export type RoleListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<RoleField>;
  filter?: FilterSpec<RoleField>;
}>;

type RoleDbRow = Readonly<{
  id: string;
  name: string;
  permissions: readonly string[] | null;
  created_at: Date | string;
  members_count?: number | string | null;
  invites_count?: number | string | null;
}>;

type RoleUsage = Readonly<{ members_count: number; invites_count: number }>;

const SQL_FIELDS: Readonly<Record<RoleField, string>> = {
  id: 'r.id',
  name: 'r.name',
  created_at: 'r.created_at',
};

const TEXT_FIELDS = new Set<RoleField>(['id', 'name']);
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

const ROLE_COLUMNS = 'r.id, r.name, r.permissions, r.created_at';
const USAGE_COLUMNS = `
  (SELECT count(*) FROM user_roles ur WHERE ur.tenant_id = r.tenant_id AND ur.role_id = r.id) AS members_count,
  (SELECT count(*) FROM invites i WHERE i.tenant_id = r.tenant_id AND i.role_id = r.id) AS invites_count`;

function rowsFrom<Row extends Record<string, unknown>>(result: unknown): readonly Row[] {
  return (result as QueryResult<Row>).rows;
}

function isRoleField(value: string): value is RoleField {
  return (ROLE_FIELDS as readonly string[]).includes(value);
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function nameTaken(name: string): ConflictError {
  return new ConflictError({ entity: 'role', field: 'name', reason: 'name_taken', name });
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function count(value: number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

function isKnownPermission(value: string): value is Permission {
  return (ALL_API_PERMISSIONS as readonly string[]).includes(value);
}

/** Trims the name; an empty or over-long name is refused. */
export function normalizeRoleName(value: unknown): string {
  if (typeof value !== 'string') throw validation('name', 'required');
  const name = value.trim();
  if (name === '') throw validation('name', 'required');
  if (name.length > MAX_NAME_LENGTH) throw validation('name', 'too_long');
  return name;
}

/**
 * Accepts only permissions from ALL_API_PERMISSIONS (the single source), drops repeats and
 * returns them in the order of that list, so two equal sets always compare equal.
 */
export function normalizeRolePermissions(value: unknown): readonly Permission[] {
  if (!Array.isArray(value)) throw validation('permissions', 'invalid_list');
  const requested = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') throw validation('permissions', 'invalid_permission');
    if (!isKnownPermission(item)) {
      throw new ValidationError({
        field: 'permissions',
        reason: 'unknown_permission',
        permission: item,
      });
    }
    requested.add(item);
  }
  return ALL_API_PERMISSIONS.filter((candidate) => requested.has(candidate));
}

function samePermissions(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function isOwnerRole(row: Pick<RoleDbRow, 'name'>): boolean {
  return row.name === OWNER_ROLE_NAME;
}

function roleFromRow(row: RoleDbRow, usage?: RoleUsage): Role {
  const stored = Array.isArray(row.permissions) ? row.permissions : [];
  return {
    id: assertUlid(row.id),
    name: row.name,
    permissions: stored.filter(isKnownPermission),
    members_count: usage?.members_count ?? count(row.members_count),
    invites_count: usage?.invites_count ?? count(row.invites_count),
    created_at: timestamp(row.created_at),
  };
}

function appendFilter(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<RoleField>,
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

export function parseRoleListOptions(parameters: URLSearchParams): RoleListOptions {
  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'name';
  if (!isRoleField(sortField)) throw validation('sort', 'field_not_allowed');
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }
  const filterField = parameters.get('filter_field');
  const filterOperator = parameters.get('filter_op');
  const filterValue = parameters.get('filter_value');
  let filter: FilterSpec<RoleField> | undefined;
  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || !isRoleField(filterField)) {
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

function readId(idOrInput: unknown, maybeInput?: unknown): Ulid {
  let rawId: unknown;
  if (typeof idOrInput === 'string') {
    rawId = idOrInput;
  } else if (typeof idOrInput === 'object' && idOrInput !== null && !Array.isArray(idOrInput)) {
    const obj = idOrInput as Record<string, unknown>;
    rawId = obj.id ?? obj.role_id;
  }
  if (
    rawId === undefined &&
    typeof maybeInput === 'object' &&
    maybeInput !== null &&
    !Array.isArray(maybeInput)
  ) {
    const obj = maybeInput as Record<string, unknown>;
    rawId = obj.id ?? obj.role_id;
  }
  if (typeof rawId !== 'string' || rawId === '') {
    throw validation('id', 'required');
  }
  return assertUlid(rawId);
}

function readBody(idOrInput: unknown, maybeInput?: unknown): Record<string, unknown> {
  if (typeof maybeInput === 'object' && maybeInput !== null && !Array.isArray(maybeInput)) {
    return maybeInput as Record<string, unknown>;
  }
  if (typeof idOrInput === 'object' && idOrInput !== null && !Array.isArray(idOrInput)) {
    return idOrInput as Record<string, unknown>;
  }
  return {};
}

export class RolesService {
  private readonly audited: AuthorizedActionExecutor;
  private readonly cursorSecret: string;
  private readonly createId: () => Ulid;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    cursorSecret: string = process.env.ROLE_CURSOR_SECRET ??
      process.env.MEMBER_CURSOR_SECRET ??
      process.env.INVITE_CURSOR_SECRET ??
      '0'.repeat(32),
    createId: () => Ulid = generateUlid,
  ) {
    if (typeof cursorSecret !== 'string' || Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('ROLE_CURSOR_SECRET must be at least 32 bytes');
    }
    this.cursorSecret = cursorSecret;
    this.createId = createId;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: RoleListOptions): Promise<Page<Role>> {
    const context = getRequestContext();
    requirePermission(context, READ_ROLES);
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    return this.transaction.execute(async (client) => {
      const clauses: string[] = ['r.tenant_id = $1'];
      const parameters: unknown[] = [context.tenantId];

      if (options.query !== undefined) {
        parameters.push(`%${options.query.replace(/[\\%_]/g, '\\$&')}%`);
        clauses.push(`r.name ILIKE $${parameters.length} ESCAPE '\\'`);
      }

      if (options.filter !== undefined) {
        appendFilter(clauses, parameters, options.filter);
      }

      const expression = SQL_FIELDS[options.sort.field];
      if (cursorId !== undefined) {
        const anchorRows = rowsFrom<RoleDbRow>(
          await client.query(
            `SELECT ${ROLE_COLUMNS}
             FROM roles r
             WHERE r.tenant_id = $1 AND r.id = $2`,
            [context.tenantId, cursorId],
          ),
        );
        const anchor = anchorRows[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        parameters.push(anchor[options.sort.field]);
        const valueParameter = `$${parameters.length}`;
        parameters.push(cursorId);
        const idParameter = `$${parameters.length}`;
        const comparator = options.sort.direction === 'asc' ? '>' : '<';
        clauses.push(`(${expression}, r.id) ${comparator} (${valueParameter}, ${idParameter})`);
      }

      parameters.push(options.limit + 1);
      const rows = rowsFrom<RoleDbRow>(
        await client.query(
          `SELECT ${ROLE_COLUMNS},${USAGE_COLUMNS}
           FROM roles r
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${expression} ${options.sort.direction}, r.id ${options.sort.direction}
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );

      return unwrapPage(
        buildPage(
          rows.map((row) => roleFromRow(row)),
          options.limit,
          (role) => role.id,
          this.cursorSecret,
        ),
      );
    });
  }

  public async listRoles(options: RoleListOptions): Promise<Page<Role>> {
    return this.list(options);
  }

  public async get(id: string): Promise<Role> {
    const context = getRequestContext();
    requirePermission(context, READ_ROLES);
    const roleId = assertUlid(id);
    return this.transaction.execute(async (client) => {
      const rows = rowsFrom<RoleDbRow>(
        await client.query(
          `SELECT ${ROLE_COLUMNS},${USAGE_COLUMNS}
           FROM roles r
           WHERE r.tenant_id = $1 AND r.id = $2`,
          [context.tenantId, roleId],
        ),
      );
      const row = rows[0];
      if (row === undefined) throw new NotFoundError();
      return roleFromRow(row);
    });
  }

  public async getRole(id: string): Promise<Role> {
    return this.get(id);
  }

  public async create(value: unknown): Promise<Role> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ROLES);

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw validation('body', 'invalid_object');
    }
    const record = value as Record<string, unknown>;
    const name = normalizeRoleName(record.name);
    const permissions = normalizeRolePermissions(record.permissions ?? []);
    const roleId = this.createId();

    try {
      return await this.audited.execute(
        WRITE_ROLES,
        {
          action: 'role.created',
          targetType: 'role',
          targetId: roleId,
          payload: (role: Role) => ({
            changes: auditFieldChanges(
              undefined,
              { name: role.name, permissions: role.permissions },
              ROLE_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          const taken = rowsFrom<{ id: string }>(
            await client.query(
              `SELECT id FROM roles WHERE tenant_id = $1 AND name = $2 LIMIT 1`,
              [context.tenantId, name],
            ),
          );
          if (taken[0] !== undefined) throw nameTaken(name);

          const rows = rowsFrom<RoleDbRow>(
            await client.query(
              `INSERT INTO roles (id, tenant_id, name, permissions)
               VALUES ($1, $2, $3, $4::text[])
               RETURNING id, name, permissions, created_at`,
              [roleId, context.tenantId, name, [...permissions]],
            ),
          );
          const row = rows[0] ?? { id: roleId, name, permissions, created_at: new Date() };
          return roleFromRow(row, { members_count: 0, invites_count: 0 });
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw nameTaken(name);
      throw error;
    }
  }

  public async createRole(value: unknown): Promise<Role> {
    return this.create(value);
  }

  public async update(idOrInput: unknown, maybeInput?: unknown): Promise<Role> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ROLES);

    const roleId = readId(idOrInput, maybeInput);
    const body = readBody(idOrInput, maybeInput);
    const nextName = body.name === undefined ? undefined : normalizeRoleName(body.name);
    const nextPermissions =
      body.permissions === undefined ? undefined : normalizeRolePermissions(body.permissions);
    if (nextName === undefined && nextPermissions === undefined) {
      throw validation('body', 'nothing_to_update');
    }

    let before: Readonly<{ name: string; permissions: readonly Permission[] }> | undefined;

    try {
      return await this.audited.execute(
        WRITE_ROLES,
        {
          action: 'role.updated',
          targetType: 'role',
          targetId: roleId,
          payload: (role: Role) => ({
            changes: auditFieldChanges(
              before,
              { name: role.name, permissions: role.permissions },
              ROLE_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          const rows = rowsFrom<RoleDbRow>(
            await client.query(
              `SELECT id, name, permissions, created_at FROM roles
               WHERE tenant_id = $1 AND id = $2
               FOR UPDATE`,
              [context.tenantId, roleId],
            ),
          );
          const row = rows[0];
          if (row === undefined) throw new NotFoundError();
          const current = roleFromRow(row);
          before = { name: current.name, permissions: current.permissions };

          if (isOwnerRole(row)) {
            if (nextName !== undefined && nextName !== OWNER_ROLE_NAME) {
              throw validation('name', 'owner_protected');
            }
            if (
              nextPermissions !== undefined &&
              !samePermissions(nextPermissions, ALL_API_PERMISSIONS)
            ) {
              throw validation('permissions', 'owner_protected');
            }
          }

          const name = nextName ?? current.name;
          const permissions = nextPermissions ?? current.permissions;

          if (name !== current.name) {
            const taken = rowsFrom<{ id: string }>(
              await client.query(
                `SELECT id FROM roles WHERE tenant_id = $1 AND name = $2 AND id <> $3 LIMIT 1`,
                [context.tenantId, name, roleId],
              ),
            );
            if (taken[0] !== undefined) throw nameTaken(name);
          }

          const updated = rowsFrom<RoleDbRow>(
            await client.query(
              `UPDATE roles
               SET name = $3, permissions = $4::text[]
               WHERE tenant_id = $1 AND id = $2
               RETURNING id, name, permissions, created_at`,
              [context.tenantId, roleId, name, [...permissions]],
            ),
          );
          const usage = await this.usageOf(client, context.tenantId, roleId);
          return roleFromRow(updated[0] ?? { ...row, name, permissions }, usage);
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw nameTaken(nextName ?? '');
      throw error;
    }
  }

  public async updateRole(idOrInput: unknown, maybeInput?: unknown): Promise<Role> {
    return this.update(idOrInput, maybeInput);
  }

  public async remove(idOrInput: unknown, maybeInput?: unknown): Promise<Role> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ROLES);
    const roleId = readId(idOrInput, maybeInput);

    return await this.audited.execute(
      WRITE_ROLES,
      {
        action: 'role.deleted',
        targetType: 'role',
        targetId: roleId,
        payload: (role: Role) => ({
          changes: auditFieldChanges(
            { name: role.name, permissions: role.permissions },
            undefined,
            ROLE_HISTORY_FIELDS,
          ),
        }),
      },
      async (client) => {
        const rows = rowsFrom<RoleDbRow>(
          await client.query(
            `SELECT id, name, permissions, created_at FROM roles
             WHERE tenant_id = $1 AND id = $2
             FOR UPDATE`,
            [context.tenantId, roleId],
          ),
        );
        const row = rows[0];
        if (row === undefined) throw new NotFoundError();
        if (isOwnerRole(row)) throw validation('role', 'owner_protected');

        const usage = await this.usageOf(client, context.tenantId, roleId);
        if (usage.members_count > 0 || usage.invites_count > 0) {
          throw new ValidationError({
            field: 'role',
            reason: 'in_use',
            members_count: usage.members_count,
            invites_count: usage.invites_count,
          });
        }

        await client.query(`DELETE FROM roles WHERE tenant_id = $1 AND id = $2`, [
          context.tenantId,
          roleId,
        ]);
        return roleFromRow(row, usage);
      },
    );
  }

  public async removeRole(idOrInput: unknown, maybeInput?: unknown): Promise<Role> {
    return this.remove(idOrInput, maybeInput);
  }

  private async usageOf(client: SqlClient, tenantId: string, roleId: string): Promise<RoleUsage> {
    const rows = rowsFrom<{ members_count: number | string; invites_count: number | string }>(
      await client.query(
        `SELECT
           (SELECT count(*) FROM user_roles ur WHERE ur.tenant_id = $1 AND ur.role_id = $2) AS members_count,
           (SELECT count(*) FROM invites i WHERE i.tenant_id = $1 AND i.role_id = $2) AS invites_count`,
        [tenantId, roleId],
      ),
    );
    const row = rows[0];
    return {
      members_count: count(row?.members_count),
      invites_count: count(row?.invites_count),
    };
  }
}
