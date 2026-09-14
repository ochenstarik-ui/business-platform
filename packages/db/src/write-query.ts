import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildValuesPlaceholders } from './values-placeholders.js';
import { buildSetClause } from './set-clause.js';
import { buildWhereEquals } from './where-equals.js';

export interface InsertQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly columns: readonly string[]; // куда пишем
  readonly allowedColumns: readonly string[]; // белый список
  readonly returning?: readonly string[]; // что вернуть (тоже из белого списка)
}

export interface UpdateQuerySpec {
  readonly table: string;
  readonly columns: readonly string[]; // что обновляем
  readonly whereEquals: readonly string[]; // по каким полям ищем (непустой!)
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface UpsertQuerySpec {
  readonly table: string;
  /** Колонки для вставки; порядок сохраняется в parameterOrder. */
  readonly columns: readonly string[];
  /** Колонки конфликта (уникальный индекс), непустой список. */
  readonly conflictColumns: readonly string[];
  /**
   * Колонки, обновляемые при конфликте. Пустой список означает DO NOTHING —
   * это разные намерения, и их нельзя смешивать.
   */
  readonly updateColumns: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltQuery {
  readonly sql: string;
  /** порядок параметров: имена колонок в том порядке, в каком вызывающий должен передать значения */
  readonly parameterOrder: readonly string[];
}

function parseAllowedSet(rawAllowed: unknown): { allowedSet: Set<string>; allowedList: readonly string[] } {
  if (!Array.isArray(rawAllowed)) {
    return { allowedSet: new Set<string>(), allowedList: [] };
  }

  const validStrings: string[] = [];
  for (let i = 0; i < rawAllowed.length; i++) {
    const item = rawAllowed[i];
    if (typeof item === 'string') {
      validStrings.push(item);
    }
  }

  return { allowedSet: new Set(validStrings), allowedList: validStrings };
}

function validateColumns(
  rawColumns: unknown,
  allowedSet?: Set<string>,
): Result<{ columns: string[]; quotedColumns: string[] }, ValidationError> {
  if (!rawColumns || !Array.isArray(rawColumns) || rawColumns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  const seenColumns = new Set<string>();
  const columns: string[] = [];
  const quotedColumns: string[] = [];

  for (let i = 0; i < rawColumns.length; i++) {
    const col = rawColumns[i];
    if (typeof col !== 'string' || (allowedSet !== undefined && !allowedSet.has(col))) {
      return err(new ValidationError({ field: 'columns', reason: 'field_not_allowed' }));
    }

    if (seenColumns.has(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'duplicate_column' }));
    }
    seenColumns.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    columns.push(col);
    quotedColumns.push(quoteResult.value);
  }

  return ok({ columns, quotedColumns });
}

function validateReturning(
  rawReturning: unknown,
  allowedSet?: Set<string>,
): Result<string[] | undefined, ValidationError> {
  if (rawReturning === undefined) {
    return ok(undefined);
  }

  if (!rawReturning || !Array.isArray(rawReturning) || rawReturning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'field_not_allowed' }));
  }

  const seenReturning = new Set<string>();
  const quotedReturning: string[] = [];

  for (let i = 0; i < rawReturning.length; i++) {
    const col = rawReturning[i];
    if (typeof col !== 'string' || (allowedSet !== undefined && !allowedSet.has(col))) {
      return err(new ValidationError({ field: 'returning', reason: 'field_not_allowed' }));
    }

    if (seenReturning.has(col)) {
      return err(new ValidationError({ field: 'returning', reason: 'duplicate_column' }));
    }
    seenReturning.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    quotedReturning.push(quoteResult.value);
  }

  return ok(quotedReturning);
}

export function buildInsertQuery(spec: unknown): Result<BuiltQuery, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  const { allowedSet } = parseAllowedSet(s.allowedColumns);

  const columnsValidation = validateColumns(s.columns, allowedSet);
  if (!columnsValidation.ok) {
    return columnsValidation;
  }

  const returningValidation = validateReturning(s.returning, allowedSet);
  if (!returningValidation.ok) {
    return returningValidation;
  }

  const placeholdersResult = buildValuesPlaceholders(1, columnsValidation.value.columns.length, 1);
  if (!placeholdersResult.ok) {
    return placeholdersResult;
  }

  let sql = `INSERT INTO ${tableResult.value} (${columnsValidation.value.quotedColumns.join(', ')}) VALUES ${placeholdersResult.value}`;

  if (returningValidation.value !== undefined) {
    sql += ` RETURNING ${returningValidation.value.join(', ')}`;
  }

  const builtQuery: BuiltQuery = Object.freeze({
    sql,
    parameterOrder: Object.freeze([...columnsValidation.value.columns]),
  });

  return ok(builtQuery);
}

export function buildUpdateQuery(spec: unknown): Result<BuiltQuery, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  const { allowedSet, allowedList } = parseAllowedSet(s.allowedColumns);

  const columnsValidation = validateColumns(s.columns, allowedSet);
  if (!columnsValidation.ok) {
    return columnsValidation;
  }

  const rawWhereEquals = s.whereEquals;
  if (!rawWhereEquals || !Array.isArray(rawWhereEquals) || rawWhereEquals.length === 0) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'empty_where' }));
  }

  const returningValidation = validateReturning(s.returning, allowedSet);
  if (!returningValidation.ok) {
    return returningValidation;
  }

  const setResult = buildSetClause(columnsValidation.value.columns, allowedList, 1);
  if (!setResult.ok) {
    return setResult;
  }

  const whereStartIndex = columnsValidation.value.columns.length + 1;
  const whereResult = buildWhereEquals(rawWhereEquals as readonly string[], allowedList, whereStartIndex);
  if (!whereResult.ok) {
    return whereResult;
  }

  let sql = `UPDATE ${tableResult.value} ${setResult.value} ${whereResult.value}`;

  if (returningValidation.value !== undefined) {
    sql += ` RETURNING ${returningValidation.value.join(', ')}`;
  }

  const whereColumns: string[] = [];
  for (let i = 0; i < rawWhereEquals.length; i++) {
    whereColumns.push(rawWhereEquals[i] as string);
  }

  const parameterOrder = Object.freeze([...columnsValidation.value.columns, ...whereColumns]);

  const builtQuery: BuiltQuery = Object.freeze({
    sql,
    parameterOrder,
  });

  return ok(builtQuery);
}

export function buildUpsertQuery(spec: unknown): Result<BuiltQuery, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  const allowedSet =
    s.allowedColumns !== undefined ? parseAllowedSet(s.allowedColumns).allowedSet : undefined;

  const columnsValidation = validateColumns(s.columns, allowedSet);
  if (!columnsValidation.ok) {
    return columnsValidation;
  }

  const rawConflictColumns = s.conflictColumns;
  if (!rawConflictColumns || !Array.isArray(rawConflictColumns) || rawConflictColumns.length === 0) {
    return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
  }

  const seenConflict = new Set<string>();
  const quotedConflictColumns: string[] = [];

  for (let i = 0; i < rawConflictColumns.length; i++) {
    const col = rawConflictColumns[i];
    if (typeof col !== 'string') {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
    }

    if (allowedSet !== undefined && !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'column_not_allowed' }));
    }

    if (seenConflict.has(col)) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'duplicate_column' }));
    }
    seenConflict.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    quotedConflictColumns.push(quoteResult.value);
  }

  const rawUpdateColumns = s.updateColumns;
  if (!rawUpdateColumns || !Array.isArray(rawUpdateColumns)) {
    return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
  }

  const columnsSet = new Set(columnsValidation.value.columns);
  const seenUpdate = new Set<string>();
  const quotedUpdateClauses: string[] = [];

  for (let i = 0; i < rawUpdateColumns.length; i++) {
    const col = rawUpdateColumns[i];
    if (typeof col !== 'string') {
      return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
    }

    if (!columnsSet.has(col)) {
      return err(new ValidationError({ field: 'updateColumns', reason: 'unknown_column' }));
    }

    if (seenUpdate.has(col)) {
      return err(new ValidationError({ field: 'updateColumns', reason: 'duplicate_column' }));
    }
    seenUpdate.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    quotedUpdateClauses.push(`${quoteResult.value} = EXCLUDED.${quoteResult.value}`);
  }

  const returningValidation = validateReturning(s.returning, allowedSet);
  if (!returningValidation.ok) {
    return returningValidation;
  }

  const placeholdersResult = buildValuesPlaceholders(1, columnsValidation.value.columns.length, 1);
  if (!placeholdersResult.ok) {
    return placeholdersResult;
  }

  let sql = `INSERT INTO ${tableResult.value} (${columnsValidation.value.quotedColumns.join(', ')}) VALUES ${placeholdersResult.value}`;

  if (quotedUpdateClauses.length === 0) {
    sql += ` ON CONFLICT (${quotedConflictColumns.join(', ')}) DO NOTHING`;
  } else {
    sql += ` ON CONFLICT (${quotedConflictColumns.join(', ')}) DO UPDATE SET ${quotedUpdateClauses.join(', ')}`;
  }

  if (returningValidation.value !== undefined) {
    sql += ` RETURNING ${returningValidation.value.join(', ')}`;
  }

  const builtQuery: BuiltQuery = Object.freeze({
    sql,
    parameterOrder: Object.freeze([...columnsValidation.value.columns]),
  });

  return ok(builtQuery);
}
