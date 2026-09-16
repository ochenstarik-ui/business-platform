
import {
  assertUlid,
  buildPage,
  ConflictError,
  filterBy,
  generateUlid,
  NotFoundError,
  permission,
  sortBy,
  ValidationError,
  type Cursor,
  type FilterOperator,
  type FilterSpec,
  type Page,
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
  buildOrderByClause,
  buildTenantScope,
  buildWhereEquals,
  quoteIdentifier,
  quoteQualifiedIdentifier,
} from '@krona/db';

export interface ContactListQuery {
  readonly sql: string;
  readonly parameters: readonly unknown[];
}

function validateSortOptions(sort: SortSpec<ContactField>): void {
  if (!isContactField(sort.field)) {
    throw validation('sort', 'field_not_allowed');
  }
  const direction = sort.direction.toUpperCase();
  if (direction !== 'ASC' && direction !== 'DESC') {
    throw validation('direction', 'invalid_direction');
  }
  const orderResult = buildOrderByClause(
    [
      { field: sort.field, direction: direction as 'ASC' | 'DESC' },
      { field: 'id', direction: direction as 'ASC' | 'DESC' },
    ],
    CONTACT_FIELDS,
  );
  if (!orderResult.ok) {
    const details = orderResult.error.details;
    throw validation(String(details?.field ?? 'sort'), String(details?.reason ?? 'field_not_allowed'));
  }
}

export function buildContactListQuery(
  options: ContactListOptions,
  companyId?: Ulid,
  cursorAnchor?: { value: unknown; id: string },
  tenantId?: string,
): ContactListQuery {
  validateSortOptions(options.sort);

  const direction = options.sort.direction.toUpperCase();
  const orderResult = buildOrderByClause(
    [
      { field: options.sort.field, direction: direction as 'ASC' | 'DESC' },
      { field: 'id', direction: direction as 'ASC' | 'DESC' },
    ],
    CONTACT_FIELDS,
  );
  if (!orderResult.ok) {
    const details = orderResult.error.details;
    throw validation(String(details?.field ?? 'sort'), String(details?.reason ?? 'field_not_allowed'));
  }
  const orderByClause = orderResult.value;

  const conditions: string[] = [];
  const parameters: unknown[] = [];

  const deletedAtQuote = quoteIdentifier('deleted_at');
  if (!deletedAtQuote.ok) {
    throw validation('deleted_at', 'invalid_identifier');
  }
  conditions.push('deleted_at IS NULL');

  let currentTenantId = tenantId;
  if (currentTenantId === undefined) {
    try {
      currentTenantId = getRequestContext().tenantId;
    } catch {
      // not in request context
    }
  }

  if (companyId === undefined && currentTenantId !== undefined) {
    parameters.push(currentTenantId);
    const tenantScopeResult = buildTenantScope({
      column: 'tenant_id',
      allowedColumns: ['tenant_id', ...CONTACT_FIELDS],
      placeholderStart: parameters.length,
    });
    if (!tenantScopeResult.ok) {
      throw validation('tenant_id', 'column_not_allowed');
    }
    conditions.push(tenantScopeResult.value.clause);
  }

  if (companyId !== undefined) {
    parameters.push(companyId);
    const companyWhere = buildWhereEquals(['company_id'], CONTACT_FIELDS, parameters.length);
    if (!companyWhere.ok) {
      const details = companyWhere.error.details;
      throw validation(String(details?.field ?? 'company_id'), String(details?.reason ?? 'field_not_allowed'));
    }
    conditions.push(companyWhere.value.replace(/"/g, '').slice(6));
  }

  if (options.query !== undefined) {
    parameters.push(`%${options.query.replace(/[\\%_]/g, '\\$&')}%`);
    const searchParam = `$${parameters.length}`;
    conditions.push(
      `(first_name ILIKE ${searchParam} ESCAPE '\\' OR last_name ILIKE ${searchParam} ESCAPE '\\' OR email ILIKE ${searchParam} ESCAPE '\\' OR phone ILIKE ${searchParam} ESCAPE '\\')`,
    );
  }

  if (options.filter !== undefined) {
    appendFilter(conditions, parameters, options.filter);
  }

  const expression = sortExpression(options.sort.field);
  if (cursorAnchor !== undefined) {
    parameters.push(cursorAnchor.value);
    const valueParameter = `$${parameters.length}`;
    parameters.push(cursorAnchor.id);
    const idParameter = `$${parameters.length}`;
    const comparator = options.sort.direction === 'asc' ? '>' : '<';
    const anchorExpression = NULLABLE_FIELDS.has(options.sort.field)
      ? `COALESCE(${valueParameter}::text, '')`
      : valueParameter;
    conditions.push(`(${expression}, id) ${comparator} (${anchorExpression}, ${idParameter})`);
  }

  parameters.push(options.limit + 1);
  const limitParam = `$${parameters.length}`;

  const tableResult = quoteQualifiedIdentifier('contacts');
  if (!tableResult.ok) {
    throw validation('table', 'invalid_identifier');
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const sql = `SELECT id, company_id, first_name, last_name, email, phone, custom_fields,
                  created_at, updated_at
           FROM contacts
           ${whereClause}
           ${orderByClause}
           LIMIT ${limitParam}`;

  return { sql, parameters };
}


const READ_CONTACTS = permission('contacts:read');
const WRITE_CONTACTS = permission('contacts:write');
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const CONTACT_HISTORY_FIELDS = [
  'company_id',
  'first_name',
  'last_name',
  'email',
  'phone',
  'custom_fields',
] as const;

export const CONTACT_FIELDS = [
  'id',
  'company_id',
  'first_name',
  'last_name',
  'email',
  'phone',
  'created_at',
  'updated_at',
] as const;

export type ContactField = (typeof CONTACT_FIELDS)[number];

export type Contact = Readonly<{
  id: Ulid;
  company_id: Ulid | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  custom_fields: Readonly<Record<string, unknown>>;
  created_at: string;
  updated_at: string;
}>;

export type ContactWrite = Readonly<{
  company_id?: string | null;
  first_name: string;
  last_name: string;
  email?: string | null;
  phone?: string | null;
  custom_fields?: Readonly<Record<string, unknown>>;
}>;

export type ContactListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<ContactField>;
  filter?: FilterSpec<ContactField>;
}>;

type ContactRow = Readonly<{
  id: string;
  company_id: string | null;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  custom_fields: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
}>;

const SQL_FIELDS: Readonly<Record<ContactField, string>> = {
  id: 'id',
  company_id: 'company_id',
  first_name: 'first_name',
  last_name: 'last_name',
  email: 'email',
  phone: 'phone',
  created_at: 'created_at',
  updated_at: 'updated_at',
};

const NULLABLE_FIELDS = new Set<ContactField>(['company_id', 'email', 'phone']);
const TEXT_FIELDS = new Set<ContactField>([
  'id',
  'company_id',
  'first_name',
  'last_name',
  'email',
  'phone',
]);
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

function rowsFrom<Row extends Record<string, unknown>>(result: unknown): readonly Row[] {
  return (result as QueryResult<Row>).rows;
}

function isContactField(value: string): value is ContactField {
  return (CONTACT_FIELDS as readonly string[]).includes(value);
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function requiredText(value: unknown, field: string, maximum: number): string {
  if (typeof value !== 'string') throw validation(field, 'required');
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximum) {
    throw validation(field, 'invalid_length');
  }
  return normalized;
}

function optionalText(value: unknown, field: string, maximum: number): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw validation(field, 'invalid_type');
  const normalized = value.trim();
  if (normalized.length === 0) return null;
  if (normalized.length > maximum) throw validation(field, 'invalid_length');
  return normalized;
}

function contactWriteFrom(value: unknown): ContactWrite {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw validation('body', 'invalid_object');
  }
  const record = value as Record<string, unknown>;
  const companyId = optionalText(record.company_id, 'company_id', 26);
  if (companyId !== undefined && companyId !== null) assertUlid(companyId);
  const email = optionalText(record.email, 'email', 255);
  if (email !== undefined && email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw validation('email', 'invalid_format');
  }
  const phone = optionalText(record.phone, 'phone', 32);
  const customFields = record.custom_fields;
  if (
    customFields !== undefined &&
    (typeof customFields !== 'object' || customFields === null || Array.isArray(customFields))
  ) {
    throw validation('custom_fields', 'invalid_object');
  }
  return {
    first_name: requiredText(record.first_name, 'first_name', 100),
    last_name: requiredText(record.last_name, 'last_name', 100),
    ...(companyId === undefined ? {} : { company_id: companyId }),
    ...(email === undefined ? {} : { email }),
    ...(phone === undefined ? {} : { phone }),
    ...(customFields === undefined
      ? {}
      : { custom_fields: customFields as Readonly<Record<string, unknown>> }),
  };
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function contactFromRow(row: ContactRow): Contact {
  return {
    id: assertUlid(row.id),
    company_id: row.company_id === null ? null : assertUlid(row.company_id),
    first_name: row.first_name,
    last_name: row.last_name,
    email: row.email,
    phone: row.phone,
    custom_fields: row.custom_fields,
    created_at: timestamp(row.created_at),
    updated_at: timestamp(row.updated_at),
  };
}

function contactAuditRecord(contact: Contact): Readonly<Record<string, unknown>> {
  return {
    company_id: contact.company_id,
    first_name: contact.first_name,
    last_name: contact.last_name,
    email: contact.email,
    phone: contact.phone,
    custom_fields: contact.custom_fields,
  };
}

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

export function parseContactListOptions(parameters: URLSearchParams): ContactListOptions {
  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'id';
  if (!isContactField(sortField)) throw validation('sort', 'field_not_allowed');
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }
  const filterField = parameters.get('filter_field');
  const filterOperator = parameters.get('filter_op');
  const filterValue = parameters.get('filter_value');
  let filter: FilterSpec<ContactField> | undefined;
  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || !isContactField(filterField)) {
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

function sortExpression(field: ContactField): string {
  const column = SQL_FIELDS[field];
  return NULLABLE_FIELDS.has(field) ? `COALESCE(${column}, '')` : column;
}

function appendFilter(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<ContactField>,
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

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505'
  );
}

function isForeignKeyViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23503'
  );
}


/** Tenant-scoped contact use cases; all authorization happens before a connection is opened. */
export class ContactsService {
  private readonly audited: AuthorizedActionExecutor;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly cursorSecret: string,
    createId: () => Ulid = generateUlid,
  ) {
    if (Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('CONTACT_CURSOR_SECRET must be at least 32 bytes');
    }
    this.createId = createId;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  private readonly createId: () => Ulid;

  public async list(options: ContactListOptions): Promise<Page<Contact>> {
    requirePermission(getRequestContext(), READ_CONTACTS);
    return this.listScoped(options);
  }

  public async listForCompany(
    companyId: string,
    options: ContactListOptions,
  ): Promise<Page<Contact>> {
    requirePermission(getRequestContext(), READ_CONTACTS);
    return this.listScoped(options, assertUlid(companyId));
  }

  private async listScoped(options: ContactListOptions, companyId?: Ulid): Promise<Page<Contact>> {
    validateSortOptions(options.sort);
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);
    return this.transaction.execute(async (client) => {
      if (companyId !== undefined) {
        const company = rowsFrom<{ id: string }>(
          await client.query('SELECT id FROM companies WHERE id = $1 AND deleted_at IS NULL', [
            companyId,
          ]),
        )[0];
        if (company === undefined) throw new NotFoundError();
      }
      let cursorAnchor: { value: unknown; id: string } | undefined;
      if (cursorId !== undefined) {
        const anchorParameters: unknown[] = [cursorId];
        const companyClause =
          companyId === undefined ? '' : ` AND company_id = $${anchorParameters.push(companyId)}`;
        const anchorRows = rowsFrom<ContactRow>(
          await client.query(
            `SELECT id, company_id, first_name, last_name, email, phone, custom_fields,
                    created_at, updated_at
             FROM contacts WHERE id = $1 AND deleted_at IS NULL${companyClause}`,
            anchorParameters,
          ),
        );
        const anchor = anchorRows[0];
        if (anchor === undefined) throw validation('cursor', 'missing_anchor');
        cursorAnchor = { value: anchor[options.sort.field], id: cursorId };
      }
      const { sql, parameters } = buildContactListQuery(options, companyId, cursorAnchor);
      const rows = rowsFrom<ContactRow>(await client.query(sql, parameters));
      return unwrapPage(
        buildPage(
          rows.map(contactFromRow),
          options.limit,
          (contact) => contact.id,
          this.cursorSecret,
        ),
      );
    });
  }

  public async get(id: string): Promise<Contact> {
    requirePermission(getRequestContext(), READ_CONTACTS);
    const contactId = assertUlid(id);
    return this.transaction.execute(async (client) => this.findRequired(client, contactId));
  }

  public async create(value: unknown): Promise<Contact> {
    requirePermission(getRequestContext(), WRITE_CONTACTS);
    const input = contactWriteFrom(value);
    const contactId = this.createId();
    try {
      return await this.audited.execute(
        WRITE_CONTACTS,
        {
          action: 'contact.created',
          targetType: 'contact',
          targetId: contactId,
          payload: (contact: Contact) => ({
            changes: auditFieldChanges(
              undefined,
              contactAuditRecord(contact),
              CONTACT_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          const context = getRequestContext();
          if (input.company_id !== undefined && input.company_id !== null) {
            await this.requireActiveCompany(client, input.company_id);
          }
          const rows = rowsFrom<ContactRow>(
            await client.query(
              `INSERT INTO contacts
                 (id, tenant_id, company_id, first_name, last_name, email, phone, custom_fields)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               RETURNING id, company_id, first_name, last_name, email, phone, custom_fields,
                         created_at, updated_at`,
              [
                contactId,
                context.tenantId,
                input.company_id ?? null,
                input.first_name,
                input.last_name,
                input.email ?? null,
                input.phone ?? null,
                input.custom_fields ?? {},
              ],
            ),
          );
          return contactFromRow(rows[0]!);
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictError({ entity: 'contact' });
      if (isForeignKeyViolation(error)) throw validation('company_id', 'not_found');
      throw error;
    }
  }

  public async update(id: string, value: unknown): Promise<Contact> {
    requirePermission(getRequestContext(), WRITE_CONTACTS);
    const contactId = assertUlid(id);
    const input = contactWriteFrom(value);
    try {
      const result = await this.audited.execute(
        WRITE_CONTACTS,
        {
          action: 'contact.updated',
          targetType: 'contact',
          targetId: contactId,
          payload: (change: Readonly<{ before: Contact; after: Contact }>) => ({
            changes: auditFieldChanges(
              contactAuditRecord(change.before),
              contactAuditRecord(change.after),
              CONTACT_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          if (input.company_id !== undefined && input.company_id !== null) {
            await this.requireActiveCompany(client, input.company_id);
          }
          const beforeRows = rowsFrom<ContactRow>(
            await client.query(
              `SELECT id, company_id, first_name, last_name, email, phone, custom_fields,
                      created_at, updated_at
               FROM contacts
               WHERE id = $1 AND deleted_at IS NULL
               FOR UPDATE`,
              [contactId],
            ),
          );
          const beforeRow = beforeRows[0];
          if (beforeRow === undefined) throw new NotFoundError();
          const rows = rowsFrom<ContactRow>(
            await client.query(
              `UPDATE contacts
               SET first_name = $2,
                   last_name = $3,
                   company_id = CASE WHEN $4::boolean THEN $5::varchar ELSE company_id END,
                   email = CASE WHEN $6::boolean THEN $7::varchar ELSE email END,
                   phone = CASE WHEN $8::boolean THEN $9::varchar ELSE phone END,
                   custom_fields = CASE WHEN $10::boolean THEN $11::jsonb ELSE custom_fields END,
                   updated_at = CURRENT_TIMESTAMP
               WHERE id = $1 AND deleted_at IS NULL
               RETURNING id, company_id, first_name, last_name, email, phone, custom_fields,
                         created_at, updated_at`,
              [
                contactId,
                input.first_name,
                input.last_name,
                input.company_id !== undefined,
                input.company_id ?? null,
                input.email !== undefined,
                input.email ?? null,
                input.phone !== undefined,
                input.phone ?? null,
                input.custom_fields !== undefined,
                input.custom_fields ?? {},
              ],
            ),
          );
          const row = rows[0];
          if (row === undefined) throw new NotFoundError();
          return { before: contactFromRow(beforeRow), after: contactFromRow(row) };
        },
      );
      return result.after;
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictError({ entity: 'contact' });
      if (isForeignKeyViolation(error)) throw validation('company_id', 'not_found');
      throw error;
    }
  }

  public async delete(id: string): Promise<void> {
    requirePermission(getRequestContext(), WRITE_CONTACTS);
    const contactId = assertUlid(id);
    await this.audited.execute(
      WRITE_CONTACTS,
      {
        action: 'contact.deleted',
        targetType: 'contact',
        targetId: contactId,
        payload: (before: Contact) => ({
          changes: auditFieldChanges(contactAuditRecord(before), undefined, CONTACT_HISTORY_FIELDS),
        }),
      },
      async (client) => {
        const beforeRows = rowsFrom<ContactRow>(
          await client.query(
            `SELECT id, company_id, first_name, last_name, email, phone, custom_fields,
                    created_at, updated_at
             FROM contacts
             WHERE id = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [contactId],
          ),
        );
        const beforeRow = beforeRows[0];
        if (beforeRow === undefined) throw new NotFoundError();
        const result = (await client.query(
          `UPDATE contacts
           SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND deleted_at IS NULL`,
          [contactId],
        )) as QueryResult;
        if (result.rowCount !== 1) throw new NotFoundError();
        return contactFromRow(beforeRow);
      },
    );
  }

  private async requireActiveCompany(client: SqlClient, companyId: string): Promise<void> {
    const rows = rowsFrom<{ id: string }>(
      await client.query(
        `SELECT id FROM companies
         WHERE id = $1 AND deleted_at IS NULL
         FOR KEY SHARE`,
        [assertUlid(companyId)],
      ),
    );
    if (rows[0] === undefined) throw validation('company_id', 'not_found');
  }

  private async findRequired(client: SqlClient, contactId: Ulid): Promise<Contact> {
    const rows = rowsFrom<ContactRow>(
      await client.query(
        `SELECT id, company_id, first_name, last_name, email, phone, custom_fields,
                created_at, updated_at
         FROM contacts WHERE id = $1 AND deleted_at IS NULL`,
        [contactId],
      ),
    );
    const row = rows[0];
    if (row === undefined) throw new NotFoundError();
    return contactFromRow(row);
  }
}
