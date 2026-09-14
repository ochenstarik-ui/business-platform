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
   * Необязательный маркер/токен курсора постраничности (keyset pagination).
   * Если задан (true, непустая строка токена или массив колонок),
   * построитель формирует условие курсора в WHERE по колонкам orderBy.
   * Значения курсора в SQL не подставляются, используются сквозные плейсхолдеры.
   *
   * Ошибки:
   * - Одновременно указаны after и offset -> { field: 'after', reason: 'conflicts_with_offset' }
   * - after запрошен без orderBy -> { field: 'orderBy', reason: 'required' }
   * - after запрошен с пустым orderBy -> { field: 'orderBy', reason: 'required' }
   * - Последний ключ orderBy не объявлен уникальным -> { field: 'orderBy', reason: 'last_key_not_unique' }
   * - Смешанные направления сортировки в составном ключе -> { field: 'orderBy', reason: 'mixed_order_directions' }
   * - Колонка курсора вне allowedColumns -> { field: 'after', reason: 'column_not_allowed' }
   */
  readonly after?: boolean | string | readonly string[];

  /**
   * Имя уникальной колонки (tie-breaker, например 'id'), обязанной быть
   * последним ключом сортировки в orderBy при использовании after.
   */
  readonly uniqueKey?: string;

  /**
   * Алиас для uniqueKey: имя уникальной колонки в конце orderBy.
   */
  readonly uniqueColumn?: string;

  /**
   * Флаг явного объявления уникальности последнего ключа в orderBy.
   * По умолчанию false (отказ с reason: 'last_key_not_unique').
   */
  readonly isLastKeyUnique?: boolean;

  /**
   * Список уникальных колонок таблицы в пределах арендатора.
   * Если передан, последний ключ orderBy обязан входить в этот список.
   */
  readonly uniqueColumns?: readonly string[];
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

export function buildScopedSelectQuery(spec: unknown): Result<ScopedSelect, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (
    typeof s.tenantColumn !== 'string' ||
    s.tenantColumn.length === 0 ||
    s.tenantColumn !== s.tenantColumn.trim()
  ) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (
    typeof s.deletedAtColumn !== 'string' ||
    s.deletedAtColumn.length === 0 ||
    s.deletedAtColumn !== s.deletedAtColumn.trim()
  ) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  if (!s.allowedColumns.includes(s.deletedAtColumn)) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'column_not_allowed' }));
  }

  if (s.includeDeleted !== undefined && typeof s.includeDeleted !== 'boolean') {
    return err(new ValidationError({ field: 'includeDeleted', reason: 'invalid_type' }));
  }

  const isCursor = s.after !== undefined && s.after !== false && s.after !== null;

  if (isCursor && s.offset !== undefined) {
    return err(new ValidationError({ field: 'after', reason: 'conflicts_with_offset' }));
  }

  if (s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    if (s.whereEquals.includes(s.tenantColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
    }
    if (s.whereEquals.includes(s.deletedAtColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'deleted_at_in_where' }));
    }
  }

  const tenantScopeResult = buildTenantScope({
    column: s.tenantColumn,
    allowedColumns: s.allowedColumns,
    placeholderStart: 1,
  });
  if (!tenantScopeResult.ok) {
    return tenantScopeResult;
  }

  const deletedAtQuote = quoteIdentifier(s.deletedAtColumn);
  if (!deletedAtQuote.ok) {
    return deletedAtQuote;
  }

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  if (!s.columns || !Array.isArray(s.columns) || s.columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  const allowedSet = new Set(s.allowedColumns as readonly string[]);
  const seenColumns = new Set<string>();
  const quotedColumns: string[] = [];

  for (let i = 0; i < s.columns.length; i++) {
    const col = s.columns[i];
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

  let whereEqualsClause = '';
  const whereEqualsCount = Array.isArray(s.whereEquals) ? s.whereEquals.length : 0;
  if (s.whereEquals !== undefined && s.whereEquals.length > 0) {
    const whereResult = buildWhereEquals(
      s.whereEquals as readonly string[],
      s.allowedColumns as readonly string[],
      2,
    );
    if (!whereResult.ok) {
      return whereResult;
    }
    whereEqualsClause = whereResult.value.slice(6);
  }

  let cursorClause = '';
  let cursorColumns: readonly string[] = [];

  if (isCursor) {
    if (Array.isArray(s.after) && s.after.length > 0) {
      for (const col of s.after) {
        if (typeof col !== 'string' || !allowedSet.has(col)) {
          return err(new ValidationError({ field: 'after', reason: 'column_not_allowed' }));
        }
      }
    }

    if (!s.orderBy || !Array.isArray(s.orderBy) || s.orderBy.length === 0) {
      return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
    }

    for (const specItem of s.orderBy) {
      if (!specItem || typeof specItem !== 'object' || typeof specItem.field !== 'string') {
        return err(new ValidationError({ field: 'orderBy', reason: 'required' }));
      }
      if (!allowedSet.has(specItem.field)) {
        return err(new ValidationError({ field: 'after', reason: 'column_not_allowed' }));
      }
    }

    const lastSortSpec = s.orderBy[s.orderBy.length - 1]!;
    let isUnique = false;
    if (s.isLastKeyUnique === true) {
      isUnique = true;
    } else if (typeof s.uniqueKey === 'string' && s.uniqueKey === lastSortSpec.field) {
      isUnique = true;
    } else if (typeof s.uniqueColumn === 'string' && s.uniqueColumn === lastSortSpec.field) {
      isUnique = true;
    } else if (Array.isArray(s.uniqueColumns) && s.uniqueColumns.includes(lastSortSpec.field)) {
      isUnique = true;
    }

    if (!isUnique) {
      return err(new ValidationError({ field: 'orderBy', reason: 'last_key_not_unique' }));
    }

    const directions: ('ASC' | 'DESC')[] = [];
    for (const specItem of s.orderBy) {
      let dir: 'ASC' | 'DESC' = 'ASC';
      if (specItem.direction !== undefined) {
        if (typeof specItem.direction !== 'string') {
          return err(new ValidationError({ field: 'sort', reason: 'invalid_direction' }));
        }
        const upper = specItem.direction.toUpperCase();
        if (upper !== 'ASC' && upper !== 'DESC') {
          return err(new ValidationError({ field: 'sort', reason: 'invalid_direction' }));
        }
        dir = upper;
      }
      directions.push(dir);
    }

    const firstDir = directions[0]!;
    const hasMixed = directions.some((d) => d !== firstDir);
    if (hasMixed) {
      return err(new ValidationError({ field: 'orderBy', reason: 'mixed_order_directions' }));
    }

    const sortDir = firstDir;
    const placeholderStart = 2 + whereEqualsCount;
    cursorColumns = s.orderBy.map((item) => item.field);

    if (cursorColumns.length === 1) {
      const singleCol = cursorColumns[0]!;
      const keysetResult = buildKeysetWhere({
        column: singleCol,
        direction: sortDir === 'ASC' ? 'after' : 'before',
        allowedColumns: s.allowedColumns as readonly string[],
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
  if (s.orderBy !== undefined) {
    const orderResult = buildOrderByClause(
      s.orderBy as readonly SortSpec[],
      s.allowedColumns as readonly string[],
    );
    if (!orderResult.ok) {
      return orderResult;
    }
    orderByClause = orderResult.value;
  }

  let limitOffsetClause = '';
  if (isCursor) {
    if (s.limit !== undefined) {
      if (typeof s.limit !== 'number' || !Number.isSafeInteger(s.limit) || s.limit < 0) {
        return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
      }
      const cleanLimit = s.limit === 0 ? 0 : s.limit;
      limitOffsetClause = `LIMIT ${cleanLimit}`;
    }
  } else if (s.limit !== undefined || s.offset !== undefined) {
    const offset = s.offset === undefined ? 0 : (s.offset as number);
    const limitResult = buildLimitOffsetClause(s.limit as number, offset);
    if (!limitResult.ok) {
      return limitResult;
    }
    limitOffsetClause = limitResult.value;
  }

  const conditions: string[] = [tenantScopeResult.value.clause];

  if (s.includeDeleted !== true) {
    conditions.push(`${deletedAtQuote.value} IS NULL`);
  }

  if (whereEqualsClause.length > 0) {
    conditions.push(whereEqualsClause);
  }

  if (cursorClause.length > 0) {
    conditions.push(cursorClause);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const parts = [`SELECT ${quotedColumns.join(', ')} FROM ${tableResult.value}`, whereClause];
  if (orderByClause.length > 0) {
    parts.push(orderByClause);
  }
  if (limitOffsetClause.length > 0) {
    parts.push(limitOffsetClause);
  }

  const sql = parts.join(' ');

  const parameterOrder: readonly string[] = Object.freeze([
    s.tenantColumn as string,
    ...((Array.isArray(s.whereEquals) ? s.whereEquals : []) as readonly string[]),
    ...cursorColumns,
  ]);

  const scopedSelect: ScopedSelect = Object.freeze({
    sql,
    parameterOrder,
  });

  return ok(scopedSelect);
}
