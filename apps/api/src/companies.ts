import {
  assertUlid,
  buildPage,
  ConflictError,
  decodeCursor,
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
  type Result,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { auditFieldChanges, AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

const READ_COMPANIES = permission('contacts:read');
const WRITE_COMPANIES = permission('contacts:write');
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const COMPANY_HISTORY_FIELDS = ['name', 'tax_number', 'custom_fields'] as const;

export const COMPANY_FIELDS = ['id', 'name', 'tax_number', 'created_at', 'updated_at'] as const;

export type CompanyField = (typeof COMPANY_FIELDS)[number];

export type Company = Readonly<{
  id: Ulid;
  name: string;
  tax_number: string | null;
  custom_fields: Readonly<Record<string, unknown>>;
  created_at: string;
  updated_at: string;
}>;

export type CompanyWrite = Readonly<{
  name: string;
  tax_number?: string | null;
  custom_fields?: Readonly<Record<string, unknown>>;
}>;

export type CompanyListOptions = Readonly<{
  cursor?: Cursor;
  limit: number;
  query?: string;
  sort: SortSpec<CompanyField>;
  filter?: FilterSpec<CompanyField>;
}>;

type CompanyRow = Readonly<{
  id: string;
  name: string;
  tax_number: string | null;
  custom_fields: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
}>;

const SQL_FIELDS: Readonly<Record<CompanyField, string>> = {
  id: 'id',
  name: 'name',
  tax_number: 'tax_number',
  created_at: 'created_at',
  updated_at: 'updated_at',
};

const NULLABLE_FIELDS = new Set<CompanyField>(['tax_number']);
const TEXT_FIELDS = new Set<CompanyField>(['id', 'name', 'tax_number']);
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

function isCompanyField(value: string): value is CompanyField {
  return (COMPANY_FIELDS as readonly string[]).includes(value);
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

function companyWriteFrom(value: unknown): CompanyWrite {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw validation('body', 'invalid_object');
  }
  const record = value as Record<string, unknown>;
  const taxNumber = optionalText(record.tax_number, 'tax_number', 32);
  const customFields = record.custom_fields;
  if (
    customFields !== undefined &&
    (typeof customFields !== 'object' || customFields === null || Array.isArray(customFields))
  ) {
    throw validation('custom_fields', 'invalid_object');
  }
  return {
    name: requiredText(record.name, 'name', 255),
    ...(taxNumber === undefined ? {} : { tax_number: taxNumber }),
    ...(customFields === undefined
      ? {}
      : { custom_fields: customFields as Readonly<Record<string, unknown>> }),
  };
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function companyFromRow(row: CompanyRow): Company {
  return {
    id: assertUlid(row.id),
    name: row.name,
    tax_number: row.tax_number,
    custom_fields: row.custom_fields,
    created_at: timestamp(row.created_at),
    updated_at: timestamp(row.updated_at),
  };
}

function companyAuditRecord(company: Company): Readonly<Record<string, unknown>> {
  return {
    name: company.name,
    tax_number: company.tax_number,
    custom_fields: company.custom_fields,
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

export function parseCompanyListOptions(parameters: URLSearchParams): CompanyListOptions {
  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'id';
  if (!isCompanyField(sortField)) throw validation('sort', 'field_not_allowed');
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }
  const filterField = parameters.get('filter_field');
  const filterOperator = parameters.get('filter_op');
  const filterValue = parameters.get('filter_value');
  let filter: FilterSpec<CompanyField> | undefined;
  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || !isCompanyField(filterField)) {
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

function sortExpression(field: CompanyField): string {
  const column = SQL_FIELDS[field];
  return NULLABLE_FIELDS.has(field) ? `COALESCE(${column}, '')` : column;
}

function appendFilter(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<CompanyField>,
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

function unwrapPage<T>(pageResult: Result<Page<T>, ValidationError>): Page<T> {
  if (!pageResult.ok) {
    const details = (pageResult.error.details ?? {}) as Record<string, unknown>;
    const field = (pageResult.error as unknown as Record<string, unknown>).field ?? details.field;
    const reason =
      (pageResult.error as unknown as Record<string, unknown>).reason ?? details.reason;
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
  return pageResult.value;
}

/** Tenant-scoped company use cases protected by the CRM contact permissions. */
export class CompaniesService {
  private readonly audited: AuthorizedActionExecutor;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly cursorSecret: string,
    createId: () => Ulid = generateUlid,
  ) {
    if (Buffer.byteLength(cursorSecret, 'utf8') < 32) {
      throw new Error('COMPANY_CURSOR_SECRET must be at least 32 bytes');
    }
    this.createId = createId;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  private readonly createId: () => Ulid;

  public async list(options: CompanyListOptions): Promise<Page<Company>> {
    requirePermission(getRequestContext(), READ_COMPANIES);
    const cursorId = this.decodeCursor(options.cursor);
    return this.transaction.execute(async (client) => {
      const clauses = ['deleted_at IS NULL'];
      const parameters: unknown[] = [];
      if (options.query !== undefined) {
        parameters.push(`%${options.query.replace(/[\\%_]/g, '\\$&')}%`);
        clauses.push(
          `(name ILIKE $${parameters.length} ESCAPE '\\' OR tax_number ILIKE $${parameters.length} ESCAPE '\\')`,
        );
      }
      if (options.filter !== undefined) appendFilter(clauses, parameters, options.filter);
      const expression = sortExpression(options.sort.field);
      if (cursorId !== undefined) {
        const anchorRows = rowsFrom<CompanyRow>(
          await client.query(
            `SELECT id, name, tax_number, custom_fields, created_at, updated_at
             FROM companies WHERE id = $1 AND deleted_at IS NULL`,
            [cursorId],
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
        clauses.push(`(${expression}, id) ${comparator} (${anchorExpression}, ${idParameter})`);
      }
      parameters.push(options.limit + 1);
      const rows = rowsFrom<CompanyRow>(
        await client.query(
          `SELECT id, name, tax_number, custom_fields, created_at, updated_at
           FROM companies
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${expression} ${options.sort.direction}, id ${options.sort.direction}
           LIMIT $${parameters.length}`,
          parameters,
        ),
      );
      return unwrapPage(
        buildPage(
          rows.map(companyFromRow),
          options.limit,
          (company) => company.id,
          this.cursorSecret,
        ),
      );
    });
  }

  public async get(id: string): Promise<Company> {
    requirePermission(getRequestContext(), READ_COMPANIES);
    const companyId = assertUlid(id);
    return this.transaction.execute(async (client) => this.findRequired(client, companyId));
  }

  public async create(value: unknown): Promise<Company> {
    requirePermission(getRequestContext(), WRITE_COMPANIES);
    const input = companyWriteFrom(value);
    const companyId = this.createId();
    try {
      return await this.audited.execute(
        WRITE_COMPANIES,
        {
          action: 'company.created',
          targetType: 'company',
          targetId: companyId,
          payload: (company: Company) => ({
            changes: auditFieldChanges(
              undefined,
              companyAuditRecord(company),
              COMPANY_HISTORY_FIELDS,
            ),
          }),
        },
        async (client) => {
          const context = getRequestContext();
          const rows = rowsFrom<CompanyRow>(
            await client.query(
              `INSERT INTO companies (id, tenant_id, name, tax_number, custom_fields)
               VALUES ($1, $2, $3, $4, $5)
               RETURNING id, name, tax_number, custom_fields, created_at, updated_at`,
              [
                companyId,
                context.tenantId,
                input.name,
                input.tax_number ?? null,
                input.custom_fields ?? {},
              ],
            ),
          );
          return companyFromRow(rows[0]!);
        },
      );
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw new ConflictError({ entity: 'company' });
      throw error;
    }
  }

  public async update(id: string, value: unknown): Promise<Company> {
    requirePermission(getRequestContext(), WRITE_COMPANIES);
    const companyId = assertUlid(id);
    const input = companyWriteFrom(value);
    const result = await this.audited.execute(
      WRITE_COMPANIES,
      {
        action: 'company.updated',
        targetType: 'company',
        targetId: companyId,
        payload: (change: Readonly<{ before: Company; after: Company }>) => ({
          changes: auditFieldChanges(
            companyAuditRecord(change.before),
            companyAuditRecord(change.after),
            COMPANY_HISTORY_FIELDS,
          ),
        }),
      },
      async (client) => {
        const beforeRows = rowsFrom<CompanyRow>(
          await client.query(
            `SELECT id, name, tax_number, custom_fields, created_at, updated_at
             FROM companies
             WHERE id = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [companyId],
          ),
        );
        const beforeRow = beforeRows[0];
        if (beforeRow === undefined) throw new NotFoundError();
        const rows = rowsFrom<CompanyRow>(
          await client.query(
            `UPDATE companies
             SET name = $2,
                 tax_number = CASE WHEN $3::boolean THEN $4::varchar ELSE tax_number END,
                 custom_fields = CASE WHEN $5::boolean THEN $6::jsonb ELSE custom_fields END,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $1 AND deleted_at IS NULL
             RETURNING id, name, tax_number, custom_fields, created_at, updated_at`,
            [
              companyId,
              input.name,
              input.tax_number !== undefined,
              input.tax_number ?? null,
              input.custom_fields !== undefined,
              input.custom_fields ?? {},
            ],
          ),
        );
        const row = rows[0];
        if (row === undefined) throw new NotFoundError();
        return { before: companyFromRow(beforeRow), after: companyFromRow(row) };
      },
    );
    return result.after;
  }

  public async delete(id: string): Promise<void> {
    requirePermission(getRequestContext(), WRITE_COMPANIES);
    const companyId = assertUlid(id);
    await this.audited.execute(
      WRITE_COMPANIES,
      {
        action: 'company.deleted',
        targetType: 'company',
        targetId: companyId,
        payload: (before: Company) => ({
          changes: auditFieldChanges(companyAuditRecord(before), undefined, COMPANY_HISTORY_FIELDS),
        }),
      },
      async (client) => {
        const company = rowsFrom<CompanyRow>(
          await client.query(
            `SELECT id, name, tax_number, custom_fields, created_at, updated_at
             FROM companies
             WHERE id = $1 AND deleted_at IS NULL
             FOR UPDATE`,
            [companyId],
          ),
        )[0];
        if (company === undefined) throw new NotFoundError();

        const linkedContact = rowsFrom<{ id: string }>(
          await client.query(
            `SELECT id FROM contacts
             WHERE company_id = $1 AND deleted_at IS NULL
             LIMIT 1`,
            [companyId],
          ),
        )[0];
        if (linkedContact !== undefined) {
          throw new ConflictError({ entity: 'company', reason: 'contacts_linked' });
        }

        await client.query(
          `UPDATE companies
           SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [companyId],
        );
        return companyFromRow(company);
      },
    );
  }

  private decodeCursor(cursor: Cursor | undefined): Ulid | undefined {
    if (cursor === undefined) return undefined;
    const decoded = decodeCursor(cursor, this.cursorSecret);
    if (!decoded.ok) throw decoded.error;
    return decoded.value;
  }

  private async findRequired(client: SqlClient, companyId: Ulid): Promise<Company> {
    const rows = rowsFrom<CompanyRow>(
      await client.query(
        `SELECT id, name, tax_number, custom_fields, created_at, updated_at
         FROM companies WHERE id = $1 AND deleted_at IS NULL`,
        [companyId],
      ),
    );
    const row = rows[0];
    if (row === undefined) throw new NotFoundError();
    return companyFromRow(row);
  }
}
