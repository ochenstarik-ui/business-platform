import { Buffer } from 'node:buffer';
import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  acceptInvite,
  assertUlid,
  buildPage,
  ConflictError,
  filterBy,
  generateUlid,
  hashOneTimeSecret,
  INVITE_TTL_MS,
  isErr,
  isOrganizationRole,
  issueInvite,
  issueOneTimeSecret,
  NotFoundError,
  ORGANIZATION_ROLES,
  resolveInviteState,
  revokeInvite,
  sortBy,
  ValidationError,
  type Cursor,
  type FilterOperator,
  type FilterSpec,
  type InviteRecord,
  type InviteRole,
  type InviteState,
  type OrganizationRole,
  type Page,
  type RandomBytes,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { auditFieldChanges, AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { decodeCursor, unwrapPage } from './paging-unwrap.js';
import { getRequestContext, type RequestContext } from './request-context.js';
import { mapRow, mapRows, rowsFrom } from './row-mapper.js';
import { ApplicationTransaction } from './transaction.js';

import {
  PERMISSION_INVITES_READ,
  PERMISSION_INVITES_WRITE,
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
} from './permissions.js';

export const READ_INVITES = {
  anyOf: [PERMISSION_INVITES_READ, PERMISSION_ORGANIZATION_READ],
} as const;

export const WRITE_INVITES = {
  anyOf: [PERMISSION_INVITES_WRITE, PERMISSION_ORGANIZATION_WRITE],
} as const;

export const INVITE_PERMISSIONS = {
  read: READ_INVITES,
  write: WRITE_INVITES,
} as const;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const INVITE_HISTORY_FIELDS = ['email', 'role_id', 'state'] as const;

export const INVITE_FIELDS = [
  'id',
  'email',
  'role_id',
  'state',
  'created_at',
  'expires_at',
  'accepted_at',
] as const;

export type InviteField = (typeof INVITE_FIELDS)[number];

export type Invite = Readonly<{
  id: Ulid;
  email: string;
  role: InviteRole;
  role_id: Ulid;
  invited_by: Ulid;
  state: InviteState;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
  revoked_at?: string | null;
}>;

export type InviteWithSecret = Invite &
  Readonly<{
    token: string;
    secret: string;
  }>;

export type InviteWrite = Readonly<{
  email: string;
  role?: InviteRole | string;
  role_id?: string;
}>;

export type AcceptInviteInput = Readonly<{
  token?: string;
  secret?: string;
  email: string;
}>;

export type RevokeInviteInput = Readonly<{
  id: string;
  [key: string]: unknown;
}>;

export type InviteListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<InviteField>;
  filter?: FilterSpec<InviteField>;
}>;

type InviteDbRow = Readonly<{
  id: string;
  tenant_id: string;
  email: string;
  email_lower?: string;
  role_id: string;
  invited_by: string;
  state: string;
  token_hash: string;
  expires_at: Date | string;
  created_at: Date | string;
  accepted_at: Date | string | null;
  revoked_at?: Date | string | null;
}>;

const SQL_FIELDS: Readonly<Record<InviteField, string>> = {
  id: 'i.id',
  email: 'i.email',
  role_id: 'i.role_id',
  state: 'i.state',
  created_at: 'i.created_at',
  expires_at: 'i.expires_at',
  accepted_at: 'i.accepted_at',
};

const NULLABLE_FIELDS = new Set<InviteField>(['accepted_at']);
const TEXT_FIELDS = new Set<InviteField>(['id', 'email', 'role_id', 'state']);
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


function isInviteField(value: string): value is InviteField {
  return (INVITE_FIELDS as readonly string[]).includes(value);
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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

function sortExpression(field: InviteField): string {
  const column = SQL_FIELDS[field];
  return NULLABLE_FIELDS.has(field) ? `COALESCE(${column}, '')` : column;
}

function appendFilter(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<InviteField>,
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

function resolveActorRole(context: RequestContext): OrganizationRole | undefined {
  if (Array.isArray(context.roles)) {
    const orgRoles = context.roles.filter(isOrganizationRole);
    for (const role of ORGANIZATION_ROLES) {
      if (orgRoles.includes(role)) {
        return role;
      }
    }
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
        (p) => p === 'organization:write' || p === 'invites:write',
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

function inviteFromRow(
  row: {
    id: string;
    email: string;
    role_id: string;
    invited_by: string;
    state: string;
    expires_at: Date | string;
    created_at: Date | string;
    accepted_at: Date | string | null;
    revoked_at?: Date | string | null;
    token_hash?: string | undefined;
    role_name?: string | undefined;
  },
  now: Date = new Date(),
): Invite {
  let resolvedState: InviteState;
  if (row.state === 'revoked') {
    resolvedState = 'revoked';
  } else if (row.state === 'accepted') {
    resolvedState = 'accepted';
  } else {
    const inviteRecord: InviteRecord = {
      id: row.id,
      email: row.email,
      role: (row.role_name as InviteRole) ?? 'member',
      secretHash: row.token_hash ?? '',
      issuedAt: new Date(row.created_at),
      acceptedAt: row.accepted_at ? new Date(row.accepted_at) : null,
      revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
    };
    const stateResult = resolveInviteState({ invite: inviteRecord, now });
    resolvedState = !isErr(stateResult)
      ? stateResult.value
      : (row.state as InviteState);
  }

  return {
    id: assertUlid(row.id),
    email: row.email,
    role: (row.role_name as InviteRole) ?? 'member',
    role_id: assertUlid(row.role_id),
    invited_by: assertUlid(row.invited_by),
    state: resolvedState,
    expires_at: timestamp(row.expires_at),
    created_at: timestamp(row.created_at),
    accepted_at: row.accepted_at === null ? null : timestamp(row.accepted_at),
    ...(row.revoked_at !== undefined
      ? {
          revoked_at:
            row.revoked_at === null ? null : timestamp(row.revoked_at),
        }
      : {}),
  };
}

export function parseInviteListOptions(parameters: URLSearchParams): InviteListOptions {
  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'id';
  if (!isInviteField(sortField)) throw validation('sort', 'field_not_allowed');
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }
  const filterField = parameters.get('filter_field');
  const filterOperator = parameters.get('filter_op');
  const filterValue = parameters.get('filter_value');
  let filter: FilterSpec<InviteField> | undefined;
  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || !isInviteField(filterField)) {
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

export class InvitesService {
  private readonly audited: AuthorizedActionExecutor;
  private readonly cursorSecret: string;
  private readonly createId: () => Ulid;
  private readonly randomBytes: RandomBytes;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    cursorSecretOrCreateId: string | (() => Ulid) = process.env.INVITE_CURSOR_SECRET ??
      '0'.repeat(32),
    createIdOrRandomBytes?: (() => Ulid) | RandomBytes,
    randomBytes?: RandomBytes,
  ) {
    let resolvedCursorSecret: string;
    let resolvedCreateId: () => Ulid;
    let resolvedRandomBytes: RandomBytes;

    if (typeof cursorSecretOrCreateId === 'function') {
      resolvedCreateId = cursorSecretOrCreateId;
      resolvedCursorSecret = process.env.INVITE_CURSOR_SECRET ?? '0'.repeat(32);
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
      throw new Error('INVITE_CURSOR_SECRET must be at least 32 bytes');
    }

    this.cursorSecret = resolvedCursorSecret;
    this.createId = resolvedCreateId;
    this.randomBytes = resolvedRandomBytes;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: InviteListOptions): Promise<Page<Invite>> {
    requirePermission(getRequestContext(), READ_INVITES);
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    return this.transaction.execute(async (client) => {
      const context = getRequestContext();
      const clauses: string[] = ['i.tenant_id = $1'];
      const parameters: unknown[] = [context.tenantId];
      if (options.query !== undefined) {
        parameters.push(`%${options.query.replace(/[\\%_]/g, '\\$&')}%`);
        clauses.push(`i.email ILIKE $${parameters.length} ESCAPE '\\'`);
      }
      if (options.filter !== undefined) appendFilter(clauses, parameters, options.filter);
      const expression = sortExpression(options.sort.field);
      if (cursorId !== undefined) {
        const anchorRows = rowsFrom<InviteDbRow>(
          await client.query(
            `SELECT id, email, role_id, state, created_at, expires_at, accepted_at, revoked_at
             FROM invites WHERE tenant_id = $1 AND id = $2`,
            [context.tenantId, cursorId],
          ),
        );
        const anchor = anchorRows[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        const anchorValue = anchor[options.sort.field];
        parameters.push(anchorValue);
        const valueParameter = `$${parameters.length}`;
        parameters.push(cursorId);
        const idParameter = `$${parameters.length}`;
        const comparator = options.sort.direction === 'asc' ? '>' : '<';
        const anchorExpression = NULLABLE_FIELDS.has(options.sort.field)
          ? `COALESCE(${valueParameter}::text, '')`
          : valueParameter;
        clauses.push(`(${expression}, i.id) ${comparator} (${anchorExpression}, ${idParameter})`);
      }
      parameters.push(options.limit + 1);
      const rows = rowsFrom<InviteDbRow & { role_name?: string }>(
        await client.query(
          `SELECT i.id, i.tenant_id, i.email, i.role_id, r.name AS role_name, i.invited_by, i.state, i.token_hash, i.expires_at, i.created_at, i.accepted_at, i.revoked_at
           FROM invites i
           LEFT JOIN roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${expression} ${options.sort.direction}, i.id ${options.sort.direction}
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );
      const mapped = mapRows(rows, (r) => inviteFromRow(r));
      const page = unwrapPage(
        buildPage(
          mapped.items,
          options.limit,
          (invite) => invite.id,
          this.cursorSecret,
        ),
      );
      return Object.freeze({
        ...page,
        skippedCount: mapped.skippedCount,
        skippedReasons: mapped.skippedReasons,
      });
    });
  }

  public async get(id: string): Promise<Invite> {
    requirePermission(getRequestContext(), READ_INVITES);
    const inviteId = assertUlid(id);
    return this.transaction.execute(async (client) => {
      const context = getRequestContext();
      const rows = rowsFrom<InviteDbRow & { role_name?: string }>(
        await client.query(
          `SELECT i.id, i.tenant_id, i.email, i.role_id, r.name AS role_name, i.invited_by, i.state, i.token_hash, i.expires_at, i.created_at, i.accepted_at, i.revoked_at
           FROM invites i
           LEFT JOIN roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
           WHERE i.tenant_id = $1 AND i.id = $2`,
          [context.tenantId, inviteId],
        ),
      );
      const row = rows[0];
      if (row === undefined) throw new NotFoundError();
      return mapRow(row, (r) => inviteFromRow(r));
    });
  }

  public async issue(value: unknown): Promise<InviteWithSecret> {
    const context = getRequestContext();
    requirePermission(context, WRITE_INVITES);

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw validation('body', 'invalid_object');
    }
    const record = value as Record<string, unknown>;
    const email = record.email;
    let roleName = typeof record.role === 'string' ? record.role : undefined;
    let roleId = typeof record.role_id === 'string' ? record.role_id : undefined;

    const issued = issueOneTimeSecret(this.randomBytes);
    const plainSecret = issued.secret;
    const hashResult = hashOneTimeSecret(plainSecret);
    if (isErr(hashResult)) {
      throw hashResult.error;
    }
    const secretHash = hashResult.value;

    const inviteId = this.createId();
    const now = new Date();

    try {
      return await this.audited.execute(
        WRITE_INVITES,
        {
          action: 'invite.issued',
          targetType: 'invite',
          targetId: inviteId,
          payload: (invite: InviteWithSecret) => ({
            changes: auditFieldChanges(
              undefined,
              { email: invite.email, role_id: invite.role_id, state: invite.state },
              INVITE_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          const existingRows = rowsFrom<InviteDbRow & { role_name?: string }>(
            await client.query(
              `SELECT i.id, i.tenant_id, i.email, i.role_id, r.name AS role_name, i.token_hash, i.created_at, i.accepted_at, i.revoked_at, i.state
               FROM invites i
               LEFT JOIN roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
               WHERE i.tenant_id = $1`,
              [context.tenantId],
            ),
          );

          const existing: InviteRecord[] = existingRows.map((r) => ({
            id: r.id,
            email: r.email,
            role: (r.role_name as InviteRole) ?? 'member',
            secretHash: r.token_hash,
            issuedAt: new Date(r.created_at),
            acceptedAt: r.accepted_at ? new Date(r.accepted_at) : null,
            revokedAt: r.revoked_at ? new Date(r.revoked_at) : null,
          }));

          if (roleId !== undefined && roleName === undefined) {
            const roleRows = rowsFrom<{ id: string; name: string }>(
              await client.query(
                `SELECT id, name FROM roles WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
                [context.tenantId, roleId],
              ),
            );
            if (roleRows[0] !== undefined) {
              roleName = roleRows[0].name;
            }
          }

          const coreResult = issueInvite({
            email,
            role: roleName,
            secretHash,
            now,
            existing,
          });

          if (isErr(coreResult)) {
            throw coreResult.error;
          }

          const coreInvite = coreResult.value;

          if (roleId === undefined) {
            const roleRows = rowsFrom<{ id: string }>(
              await client.query(
                `SELECT id FROM roles WHERE tenant_id = $1 AND name = $2 LIMIT 1`,
                [context.tenantId, coreInvite.role],
              ),
            );
            if (roleRows[0] !== undefined) {
              roleId = roleRows[0].id;
            } else {
              throw validation('role', 'not_found');
            }
          }

          const rows = rowsFrom<InviteDbRow>(
            await client.query(
              `INSERT INTO invites (
                 id,
                 tenant_id,
                 email,
                 email_lower,
                 role_id,
                 invited_by,
                 state,
                 token_hash,
                 expires_at,
                 created_at
               ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)
               RETURNING id, tenant_id, email, role_id, invited_by, state, expires_at, created_at, accepted_at, revoked_at`,
              [
                inviteId,
                context.tenantId,
                coreInvite.email,
                coreInvite.email.toLowerCase(),
                roleId,
                context.userId,
                secretHash,
                new Date(now.getTime() + INVITE_TTL_MS),
                now,
              ],
            ),
          );

          const row = rows[0]!;
          return {
            id: assertUlid(row.id),
            email: row.email,
            role: coreInvite.role,
            role_id: assertUlid(row.role_id),
            invited_by: assertUlid(row.invited_by),
            state: 'pending' as const,
            expires_at: timestamp(row.expires_at),
            created_at: timestamp(row.created_at),
            accepted_at: null,
            token: plainSecret,
            secret: plainSecret,
          };
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictError({ entity: 'invite' });
      throw error;
    }
  }

  public async create(value: unknown): Promise<InviteWithSecret> {
    return this.issue(value);
  }

  public async accept(value: unknown): Promise<Invite> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw validation('body', 'invalid_object');
    }
    const record = value as Record<string, unknown>;
    const email = record.email;
    const token = record.token ?? record.secret;

    const hashResult = hashOneTimeSecret(token);
    if (isErr(hashResult)) {
      throw hashResult.error;
    }
    const secretHash = hashResult.value;

    return this.transaction.execute(async (client) => {
      const context = getRequestContext();
      const rows = rowsFrom<InviteDbRow & { role_name?: string }>(
        await client.query(
          `SELECT i.id, i.tenant_id, i.email, i.role_id, r.name AS role_name, i.invited_by, i.state, i.token_hash, i.expires_at, i.created_at, i.accepted_at, i.revoked_at
           FROM invites i
           LEFT JOIN roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
           WHERE i.tenant_id = $1 AND i.token_hash = $2
           FOR UPDATE`,
          [context.tenantId, secretHash],
        ),
      );
      const row = rows[0];
      if (row === undefined) {
        throw new NotFoundError();
      }

      const inviteRecord: InviteRecord = {
        id: row.id,
        email: row.email,
        role: (row.role_name as InviteRole) ?? 'member',
        secretHash: row.token_hash,
        issuedAt: new Date(row.created_at),
        acceptedAt: row.accepted_at ? new Date(row.accepted_at) : null,
        revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
      };

      const now = new Date();
      const acceptResult = acceptInvite({
        invite: inviteRecord,
        secretHash,
        email,
        now,
      });

      if (isErr(acceptResult)) {
        throw acceptResult.error;
      }

      const updateRows = rowsFrom<InviteDbRow>(
        await client.query(
          `UPDATE invites
           SET state = 'accepted', accepted_at = $3
           WHERE tenant_id = $1 AND id = $2
           RETURNING id, tenant_id, email, role_id, invited_by, state, expires_at, created_at, accepted_at, revoked_at`,
          [context.tenantId, row.id, now],
        ),
      );

      const updatedRow = updateRows[0] ?? row;
      const fullRow = { ...updatedRow, role_name: row.role_name };
      return mapRow(fullRow, (r) => inviteFromRow(r, now));
    });
  }

  public async acceptInvite(value: unknown): Promise<Invite> {
    return this.accept(value);
  }

  public async revoke(idOrInput: unknown, maybeInput?: unknown): Promise<Invite> {
    const context = getRequestContext();
    requirePermission(context, WRITE_INVITES);

    let rawId: unknown;
    if (typeof idOrInput === 'string') {
      rawId = idOrInput;
    } else if (typeof idOrInput === 'object' && idOrInput !== null && !Array.isArray(idOrInput)) {
      rawId = (idOrInput as Record<string, unknown>).id;
    }
    if (
      rawId === undefined &&
      typeof maybeInput === 'object' &&
      maybeInput !== null &&
      !Array.isArray(maybeInput)
    ) {
      rawId = (maybeInput as Record<string, unknown>).id;
    }

    if (typeof rawId !== 'string') {
      throw validation('id', 'required');
    }
    const inviteId = assertUlid(rawId);
    const actorRole = resolveActorRole(context);

    return this.transaction.execute(async (client) => {
      const rows = rowsFrom<InviteDbRow & { role_name?: string }>(
        await client.query(
          `SELECT i.id, i.tenant_id, i.email, i.role_id, r.name AS role_name, i.invited_by, i.state, i.token_hash, i.expires_at, i.created_at, i.accepted_at, i.revoked_at
           FROM invites i
           LEFT JOIN roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
           WHERE i.tenant_id = $1 AND i.id = $2
           FOR UPDATE`,
          [context.tenantId, inviteId],
        ),
      );
      const row = rows[0];
      if (row === undefined) {
        throw new NotFoundError();
      }

      const inviteRecord: InviteRecord = {
        id: row.id,
        email: row.email,
        role: (row.role_name as InviteRole) ?? 'member',
        secretHash: row.token_hash ?? '',
        issuedAt: new Date(row.created_at),
        acceptedAt: row.accepted_at ? new Date(row.accepted_at) : null,
        revokedAt: row.revoked_at ? new Date(row.revoked_at) : null,
      };

      const now = new Date();
      const revokeResult = revokeInvite({
        invite: inviteRecord,
        actorRole,
        now,
      });

      if (isErr(revokeResult)) {
        throw revokeResult.error;
      }

      const revokedInvite = revokeResult.value;

      const updateRows = rowsFrom<InviteDbRow>(
        await client.query(
          `UPDATE invites
           SET state = 'revoked', revoked_at = $3
           WHERE tenant_id = $1 AND id = $2
           RETURNING id, tenant_id, email, role_id, invited_by, state, expires_at, created_at, accepted_at, revoked_at`,
          [context.tenantId, row.id, revokedInvite.revokedAt],
        ),
      );

      const updatedRow = updateRows[0] ?? {
        ...row,
        state: 'revoked',
        revoked_at: revokedInvite.revokedAt,
      };
      const fullRow = { ...updatedRow, role_name: row.role_name };
      return mapRow(fullRow, (r) => inviteFromRow(r, now));
    });
  }

  public async revokeInvite(idOrInput: unknown, maybeInput?: unknown): Promise<Invite> {
    return this.revoke(idOrInput, maybeInput);
  }
}
