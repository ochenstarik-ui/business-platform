/**
 * @krona/db
 * Database schemas, migrations, RLS policies, and connection factories.
 */
export const KRONA_DB_VERSION = '0.1.0';

export { quoteIdentifier } from './quote-identifier.js';
export { buildLimitOffsetClause, type LimitOffsetOptions } from './limit-offset.js';
export { quoteQualifiedIdentifier } from './quote-qualified.js';
export { buildInClause } from './in-clause.js';
export { buildOrderByClause, type SortSpec } from './order-by.js';
export { buildSetClause } from './set-clause.js';
export { buildValuesPlaceholders } from './values-placeholders.js';
export { buildWhereEquals } from './where-equals.js';
export { buildSelectQuery, type SelectQuerySpec } from './select-query.js';
export {
  buildInsertQuery,
  buildUpdateQuery,
  buildUpsertQuery,
  type InsertQuerySpec,
  type UpdateQuerySpec,
  type UpsertQuerySpec,
  type BuiltQuery,
} from './write-query.js';
export {
  buildDeleteQuery,
  type DeleteQuerySpec,
  type BuiltDeleteQuery,
} from './delete-query.js';
export {
  buildCustomFieldColumns,
  isValidFieldKey,
  FIELD_KEY_REGEX,
  type CustomFieldColumns,
} from './custom-field-columns.js';
export {
  buildCountQuery,
  type CountQuerySpec,
} from './count-query.js';

export {
  buildKeysetWhere,
  type KeysetWhereOptions,
  type KeysetWhere,
} from './keyset-where.js';

export {
  buildTenantScope,
  type TenantScopeOptions,
  type TenantScope,
} from './tenant-scope.js';

export {
  buildScopedSelectQuery,
  buildScopedWhere,
  buildScopedTable,
  type ScopedSelectSpec,
  type ScopedSelect,
  type ScopedWhere,
} from './scoped-select.js';

export {
  buildScopedCountQuery,
  type ScopedCount,
} from './scoped-count.js';

export {
  buildScopedInsertQuery,
  buildScopedUpdateQuery,
  buildScopedDeleteQuery,
  buildScopedUpsertQuery,
  type ScopedInsertSpec,
  type ScopedUpdateSpec,
  type ScopedDeleteSpec,
  type ScopedUpsertSpec,
  type ScopedWrite,
} from './scoped-write.js';

export {
  buildSoftDeleteQuery,
  type SoftDeleteSpec,
  type SoftDelete,
} from './soft-delete.js';

export {
  buildJsonbFieldWhere,
  type JsonbFieldWhere,
} from './jsonb-field-where.js';

import {
  buildEntityRecordSelect as originalBuildEntityRecordSelect,
  ENTITY_RECORDS_SYSTEM_COLUMNS,
  ENTITY_RECORD_OPERATORS,
  type EntityRecordSelect,
  type EntityRecordSelectSpec,
  type EntityRecordFilter,
  type EntityRecordComparisonOperator,
} from './entity-record-select.js';

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function buildEntityRecordSelect(
  spec: unknown,
): ReturnType<typeof originalBuildEntityRecordSelect> {
  if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
    const s = spec as Record<string, unknown>;
    const hasSys = hasOwn(s, 'systemColumns') || hasOwn(s, 'columns');
    const hasCustom = hasOwn(s, 'customFieldKeys') || hasOwn(s, 'fieldKeys');

    if (!hasSys || !hasCustom) {
      let customFieldKeys: readonly string[] | undefined = hasCustom
        ? ((s.customFieldKeys ?? s.fieldKeys) as readonly string[] | undefined)
        : undefined;

      if (!hasCustom && hasOwn(s, 'filters') && Array.isArray(s.filters)) {
        const derived: string[] = [];
        for (let i = 0; i < s.filters.length; i++) {
          const f = s.filters[i];
          if (f && typeof f === 'object' && !Array.isArray(f)) {
            const fRecord = f as Record<string, unknown>;
            const rawKey = hasOwn(fRecord, 'key')
              ? fRecord.key
              : (hasOwn(fRecord, 'field')
                  ? fRecord.field
                  : (hasOwn(fRecord, 'fieldKey') ? fRecord.fieldKey : undefined));
            if (typeof rawKey === 'string' && !derived.includes(rawKey)) {
              derived.push(rawKey);
            }
          }
        }
        customFieldKeys = Object.freeze(derived);
      } else if (!hasCustom) {
        customFieldKeys = Object.freeze([]);
      }

      const adapted: Record<string, unknown> = {
        ...s,
        systemColumns: hasSys
          ? (s.systemColumns ?? s.columns)
          : ENTITY_RECORDS_SYSTEM_COLUMNS,
        customFieldKeys,
      };

      return originalBuildEntityRecordSelect(adapted);
    }
  }
  return originalBuildEntityRecordSelect(spec);
}

export {
  ENTITY_RECORDS_SYSTEM_COLUMNS,
  ENTITY_RECORD_OPERATORS,
  type EntityRecordSelect,
  type EntityRecordSelectSpec,
  type EntityRecordFilter,
  type EntityRecordComparisonOperator,
};

export {
  buildEntityRecordInsert,
  buildEntityRecordUpdate,
  type EntityRecordWrite,
  type EntityRecordInsertSpec,
  type EntityRecordUpdateSpec,
} from './entity-record-write.js';

export {
  buildEntityRecordCount,
  buildEntityRecordDelete,
  type EntityRecordCountSpec,
  type EntityRecordDeleteSpec,
} from './entity-record-count-delete.js';


