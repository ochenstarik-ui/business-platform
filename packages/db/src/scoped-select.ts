import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildOrderByClause, type SortSpec } from './order-by.js';
import { buildLimitOffsetClause } from './limit-offset.js';
import { buildWhereEquals } from './where-equals.js';
import { buildTenantScope } from './tenant-scope.js';
import { buildKeysetWhere } from './keyset-where.js';

export interface ScopedSelectSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора; значение подставляется первым параметром. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;

  /**
   * Необязательный булев признак включения курсорной постраничности (keyset pagination).
   * Если true, построитель формирует условие курсора в WHERE по колонкам orderBy.
   * Значения курсора в SQL не подставляются, используются сквозные плейсхолдеры.
   *
   * Ошибки:
   * - Одновременно указаны after и offset -> { field: 'after', reason: 'conflicts_with_offset' }
   * - after не является boolean -> { field: 'after', reason: 'invalid_type' }
   * - after запрошен без orderBy -> { field: 'orderBy', reason: 'required' }
   * - after запрошен с пустым orderBy -> { field: 'orderBy', reason: 'required' }
   * - Последний ключ orderBy не объявлен уникальным -> { field: 'orderBy', reason: 'last_key_not_unique' }
   * - Смешанные направления сортировки в составном ключе -> { field: 'orderBy', reason: 'mixed_order_directions' }
   * - Колонка orderBy вне allowedColumns -> { field: 'orderBy', reason: 'column_not_allowed' }
   * - Колонка orderBy не объявлена непустой в nonNullColumns -> { field: 'orderBy', reason: 'column_nullable' }
   * - nonNullColumns не является массивом строк -> { field: 'nonNullColumns', reason: 'invalid_type' }
   * - nonNullColumns содержит колонку вне allowedColumns -> { field: 'nonNullColumns', reason: 'column_not_allowed' }
   */
  readonly after?: boolean;

  /**
   * Имя уникальной колонки (tie-breaker, например 'id'), обязанной быть
   * последним ключом сортировки в orderBy при использовании after.
   */
  readonly uniqueKey?: string;

  /**
   * Список колонок, гарантированно не содержащих NULL (NOT NULL).
   * Обязателен для всех колонок курсора (orderBy) при after === true (Способ А).
   * Каждая колонка из orderBy обязана присутствовать в nonNullColumns.
   * Если колонка курсора не входит в nonNullColumns — отказ { field: 'orderBy', reason: 'column_nullable' }.
   * Если nonNullColumns не является массивом строк — отказ { field: 'nonNullColumns', reason: 'invalid_type' }.
   * Если nonNullColumns содержит колонку вне allowedColumns — отказ { field: 'nonNullColumns', reason: 'column_not_allowed' }.
   */
  readonly nonNullColumns?: readonly string[];
}

export interface ScopedSelect {
  readonly sql: string;
  /**
   * Порядок параметров в тексте SQL-запроса:
   * 1. tenantColumn ($1)
   * 2. whereEquals ($2..$k)
   * 3. after cursor columns ($k+1..$n)
   */
  readonly parameterOrder: readonly string[];
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export interface ScopedWhere {
  readonly whereClause: string;
  /**
   * Порядок параметров в тексте SQL-запроса:
   * 1. tenantColumn ($1)
   * 2. whereEquals ($2..$k)
   * 3. cursor columns ($k+1..$n) — если передан cursor
   */
  readonly parameterOrder: readonly string[];
}

/**
 * Builds a safe dynamic SQL WHERE clause and parameter order for scoped queries.
 * Validates tenantColumn, deletedAtColumn, includeDeleted, and whereEquals.
 * Silently ignores presentation fields (table, columns, orderBy, limit, offset).
 */
export function buildScopedWhere(
  spec: unknown,
  cursor?: { readonly clause?: string; readonly columns?: readonly string[] },
): Result<ScopedWhere, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const allowedColumns = hasOwn(s, 'allowedColumns') ? s.allowedColumns : undefined;
  const tenantColumn = hasOwn(s, 'tenantColumn') ? s.tenantColumn : undefined;
  const deletedAtColumn = hasOwn(s, 'deletedAtColumn') ? s.deletedAtColumn : undefined;
  const includeDeleted = hasOwn(s, 'includeDeleted') ? s.includeDeleted : undefined;
  const whereEquals = hasOwn(s, 'whereEquals') ? s.whereEquals : undefined;

  if (allowedColumns === undefined || !Array.isArray(allowedColumns)) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }

  if (allowedColumns.length === 0) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'empty_columns' }));
  }

  if (allowedColumns.some((col) => typeof col !== 'string')) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }

  if (tenantColumn === undefined || tenantColumn === null) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (typeof tenantColumn !== 'string') {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'invalid_type' }));
  }

  if (tenantColumn.length === 0 || tenantColumn !== tenantColumn.trim()) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!allowedColumns.includes(tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (deletedAtColumn === undefined || deletedAtColumn === null) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  if (typeof deletedAtColumn !== 'string') {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'invalid_type' }));
  }

  if (deletedAtColumn.length === 0 || deletedAtColumn !== deletedAtColumn.trim()) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  const allowedSet = new Set(allowedColumns as readonly string[]);

  if (!allowedSet.has(deletedAtColumn)) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'column_not_allowed' }));
  }

  if (includeDeleted !== undefined && typeof includeDeleted !== 'boolean') {
    return err(new ValidationError({ field: 'includeDeleted', reason: 'invalid_type' }));
  }

  if (whereEquals !== undefined) {
    if (!Array.isArray(whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    if (whereEquals.includes(tenantColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
    }
    if (whereEquals.includes(deletedAtColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'deleted_at_in_where' }));
    }
  }

  const tenantScopeResult = buildTenantScope({
    column: tenantColumn,
    allowedColumns: allowedColumns as readonly string[],
    placeholderStart: 1,
  });
  if (!tenantScopeResult.ok) {
    return tenantScopeResult;
  }

  const deletedAtQuote = quoteIdentifier(deletedAtColumn);
  if (!deletedAtQuote.ok) {
    return deletedAtQuote;
  }

  let whereEqualsClause = '';
  if (whereEquals !== undefined && whereEquals.length > 0) {
    const whereResult = buildWhereEquals(
      whereEquals as readonly string[],
      allowedColumns as readonly string[],
      2,
    );
    if (!whereResult.ok) {
      const details = whereResult.error.details;
      if (details && details.field === 'where') {
        const mappedReason =
          details.reason === 'field_not_allowed'
            ? 'column_not_allowed'
            : details.reason;
        return err(new ValidationError({ field: 'whereEquals', reason: mappedReason }));
      }
      return whereResult;
    }
    whereEqualsClause = whereResult.value.slice(6);
  }

  const conditions: string[] = [tenantScopeResult.value.clause];

  if (includeDeleted !== true) {
    conditions.push(`${deletedAtQuote.value} IS NULL`);
  }

  if (whereEqualsClause.length > 0) {
    conditions.push(whereEqualsClause);
  }

  if (cursor?.clause && cursor.clause.length > 0) {
    conditions.push(cursor.clause);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const parameterOrder: readonly string[] = Object.freeze([
    tenantColumn as string,
    ...((Array.isArray(whereEquals) ? whereEquals : []) as readonly string[]),
    ...(cursor?.columns ?? []),
  ]);

  return ok(
    Object.freeze({
      whereClause,
      parameterOrder,
    }),
  );
}

/**
 * Safely resolves and quotes the table name from a spec object or string for scoped queries.
 * Validates that `table` is present and a string, then quotes via quoteQualifiedIdentifier.
 */
export function buildScopedTable(specOrTable: unknown): Result<string, ValidationError> {
  let table: unknown;
  if (typeof specOrTable === 'string') {
    table = specOrTable;
  } else if (specOrTable && typeof specOrTable === 'object' && !Array.isArray(specOrTable)) {
    table = hasOwn(specOrTable, 'table') ? (specOrTable as Record<string, unknown>).table : undefined;
  } else {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  if (table === undefined) {
    return err(new ValidationError({ field: 'table', reason: 'required' }));
  }

  if (typeof table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }

  return quoteQualifiedIdentifier(table);
}

export function buildScopedSelectQuery(spec: unknown): Result<ScopedSelect, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const columns = hasOwn(s, 'columns') ? s.columns : undefined;
  const allowedColumns = hasOwn(s, 'allowedColumns') ? s.allowedColumns : undefined;
  const tenantColumn = hasOwn(s, 'tenantColumn') ? s.tenantColumn : undefined;
  const deletedAtColumn = hasOwn(s, 'deletedAtColumn') ? s.deletedAtColumn : undefined;
  const orderBy = hasOwn(s, 'orderBy') ? s.orderBy : undefined;
  const limit = hasOwn(s, 'limit') ? s.limit : undefined;
  const offset = hasOwn(s, 'offset') ? s.offset : undefined;
  const after = hasOwn(s, 'after') ? s.after : undefined;
  const uniqueKey = hasOwn(s, 'uniqueKey') ? s.uniqueKey : undefined;
  const nonNullColumns = hasOwn(s, 'nonNullColumns') ? s.nonNullColumns : undefined;

  if (after !== undefined && typeof after !== 'boolean') {
    return err(new ValidationError({ field: 'after', reason: 'invalid_type' }));
  }

  const isCursor = after === true;

  if (isCursor && offset !== undefined) {
    return err(new ValidationError({ field: 'after', reason: 'conflicts_with_offset' }));
  }

  if (
    typeof tenantColumn !== 'string' ||
    tenantColumn.length === 0 ||
    tenantColumn !== tenantColumn.trim()
  ) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (
    typeof deletedAtColumn !== 'string' ||
    deletedAtColumn.length === 0 ||
    deletedAtColumn !== deletedAtColumn.trim()
  ) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  const tableResult = buildScopedTable(spec);
  if (!tableResult.ok) {
    return tableResult;
  }

  const baseWhereResult = buildScopedWhere(spec);
  if (!baseWhereResult.ok) {
    return baseWhereResult;
  }

  const allowedSet = new Set(allowedColumns as readonly string[]);

  if (!columns || !Array.isArray(columns) || columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  const seenColumns = new Set<string>();
  const quotedColumns: string[] = [];

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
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
    quotedColumns.push(quoteResult.value);
  }

  if (nonNullColumns !== undefined) {
    if (!Array.isArray(nonNullColumns) || nonNullColumns.some((col) => typeof col !== 'string')) {
      return err(new ValidationError({ field: 'nonNullColumns', reason: 'invalid_type' }));
    }
    for (const col of nonNullColumns) {
      if (!allowedSet.has(col)) {
        return err(new ValidationError({ field: 'nonNullColumns', reason: 'column_not_allowed' }));
      }
    }
  }

  let cursorClause = '';
  let cursorColumns: string[] = [];

  if (isCursor) {
    if (!orderBy || !Array.isArray(orderBy) || orderBy.length === 0) {
      return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
    }

    const directions: ('ASC' | 'DESC')[] = [];
    cursorColumns = [];

    for (const specItem of orderBy) {
      if (!specItem || typeof specItem !== 'object' || Array.isArray(specItem)) {
        return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
      }

      if (!hasOwn(specItem, 'field')) {
        return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
      }

      const field = (specItem as Record<string, unknown>).field;
      if (typeof field !== 'string' || field.length === 0) {
        return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
      }

      if (!allowedSet.has(field)) {
        return err(new ValidationError({ field: 'orderBy', reason: 'column_not_allowed' }));
      }

      let direction: 'ASC' | 'DESC' = 'ASC';
      if (hasOwn(specItem, 'direction')) {
        const rawDir = (specItem as Record<string, unknown>).direction;
        if (rawDir !== undefined) {
          if (typeof rawDir !== 'string') {
            return err(new ValidationError({ field: 'orderBy', reason: 'invalid_direction' }));
          }
          const upper = rawDir.toUpperCase();
          if (upper !== 'ASC' && upper !== 'DESC') {
            return err(new ValidationError({ field: 'orderBy', reason: 'invalid_direction' }));
          }
          direction = upper;
        }
      }

      directions.push(direction);
      cursorColumns.push(field);
    }

    const lastSortField = cursorColumns[cursorColumns.length - 1]!;
    if (typeof uniqueKey !== 'string' || uniqueKey.length === 0 || uniqueKey !== lastSortField) {
      return err(new ValidationError({ field: 'orderBy', reason: 'last_key_not_unique' }));
    }

    const firstDir = directions[0]!;
    const hasMixed = directions.some((d) => d !== firstDir);
    if (hasMixed) {
      return err(new ValidationError({ field: 'orderBy', reason: 'mixed_order_directions' }));
    }

    if (nonNullColumns !== undefined) {
      const nonNullSet = new Set(Array.isArray(nonNullColumns) ? nonNullColumns : []);
      for (const col of cursorColumns) {
        if (!nonNullSet.has(col)) {
          return err(new ValidationError({ field: 'orderBy', reason: 'column_nullable' }));
        }
      }
    }

    const sortDir = firstDir;
    const placeholderStart = baseWhereResult.value.parameterOrder.length + 1;

    if (cursorColumns.length === 1) {
      const singleCol = cursorColumns[0]!;
      const keysetResult = buildKeysetWhere({
        column: singleCol,
        direction: sortDir === 'ASC' ? 'after' : 'before',
        allowedColumns: allowedColumns as readonly string[],
        placeholderStart,
      });
      if (!keysetResult.ok) {
        return keysetResult;
      }
      cursorClause = keysetResult.value.clause;
    } else {
      const quotedFields: string[] = [];
      const placeholders: string[] = [];
      for (let i = 0; i < cursorColumns.length; i++) {
        const col = cursorColumns[i]!;
        const q = quoteIdentifier(col);
        if (!q.ok) {
          return q;
        }
        quotedFields.push(q.value);
        placeholders.push(`$${placeholderStart + i}`);
      }
      const operator = sortDir === 'ASC' ? '>' : '<';
      cursorClause = `(${quotedFields.join(', ')}) ${operator} (${placeholders.join(', ')})`;
    }
  }

  let orderByClause = '';
  if (orderBy !== undefined) {
    if (!Array.isArray(orderBy)) {
      return err(new ValidationError({ field: 'orderBy', reason: 'invalid_type' }));
    }

    const orderResult = buildOrderByClause(
      orderBy as readonly SortSpec[],
      allowedColumns as readonly string[],
    );
    if (!orderResult.ok) {
      const details = orderResult.error.details;
      if (details && details.field === 'sort') {
        return err(new ValidationError({ field: 'orderBy', reason: details.reason }));
      }
      return orderResult;
    }
    orderByClause = orderResult.value;
  }

  let limitOffsetClause = '';
  if (isCursor) {
    if (limit !== undefined) {
      if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0) {
        return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
      }
      const cleanLimit = limit === 0 ? 0 : limit;
      limitOffsetClause = `LIMIT ${cleanLimit}`;
    }
  } else if (limit !== undefined || offset !== undefined) {
    const rawOffset = offset === undefined ? 0 : (offset as number);
    const limitResult = buildLimitOffsetClause(limit as number, rawOffset);
    if (!limitResult.ok) {
      return limitResult;
    }
    limitOffsetClause = limitResult.value;
  }

  const scopedWhereResult = isCursor
    ? buildScopedWhere(spec, {
        clause: cursorClause,
        columns: cursorColumns,
      })
    : baseWhereResult;
  if (!scopedWhereResult.ok) {
    return scopedWhereResult;
  }
  const scopedWhere = scopedWhereResult.value;

  const parts = [`SELECT ${quotedColumns.join(', ')} FROM ${tableResult.value}`, scopedWhere.whereClause];
  if (orderByClause.length > 0) {
    parts.push(orderByClause);
  }
  if (limitOffsetClause.length > 0) {
    parts.push(limitOffsetClause);
  }

  const sql = parts.join(' ');

  const scopedSelect: ScopedSelect = Object.freeze({
    sql,
    parameterOrder: scopedWhere.parameterOrder,
  });

  return ok(scopedSelect);
}
