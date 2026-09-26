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
  resolveAllowedColumns,
} from './column-allowlist.js';
export {
  extractTenantId,
  extractModuleId,
} from './spec-identifiers.js';
export {
  COMMON_SPEC_CONTROL_FIELDS,
} from './spec-control-fields.js';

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

export {
  buildEntityRecordSelect,
  ENTITY_RECORDS_SYSTEM_COLUMNS,
  ENTITY_RECORD_OPERATORS,
  type EntityRecordSelect,
  type EntityRecordSelectSpec,
  type EntityRecordFilter,
  type EntityRecordComparisonOperator,
} from './entity-record-select.js';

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

export {
  buildEntityTypeSelect,
  buildEntityTypeInsert,
  buildEntityTypeUpdate,
  buildEntityTypeDelete,
  buildFieldDefinitionSelect,
  buildFieldDefinitionInsert,
  buildFieldDefinitionUpdate,
  ENTITY_TYPES_SYSTEM_COLUMNS,
  FIELD_DEFINITIONS_SYSTEM_COLUMNS,
  type EntityTypeSelectSpec,
  type FieldDefinitionSelectSpec,
  type FieldDefinitionInsertSpec,
  type FieldDefinitionUpdateSpec,
} from './entity-type-field-queries.js';

export {
  buildOutboxInsert,
  buildOutboxClaim,
  buildOutboxUpdate,
  OUTBOX_SYSTEM_COLUMNS,
  type OutboxInsertSpec,
  type OutboxClaimSpec,
  type OutboxUpdateSpec,
} from './outbox-queries.js';

export {
  buildInboxClaim,
  buildInboxLookup,
  INBOX_SYSTEM_COLUMNS,
  type InboxClaimSpec,
  type InboxLookupSpec,
} from './inbox-queries.js';

export {
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsDelete,
  MODULE_SETTINGS_SYSTEM_COLUMNS,
  type ModuleSettingsSelectSpec,
  type ModuleSettingsUpsertSpec,
  type ModuleSettingsDeleteSpec,
} from './module-settings-queries.js';

export {
  buildInstalledModuleSelect,
  buildInstalledModulesSelect,
  buildInstalledModuleUpsert,
  buildInstalledModuleDelete,
  INSTALLED_MODULES_SYSTEM_COLUMNS,
  INSTALLED_MODULE_STATES,
  type InstalledModuleSystemColumn,
  type InstalledModuleState,
  type InstalledModuleSelectSpec,
  type InstalledModulesSelectSpec,
  type InstalledModuleUpsertSpec,
  type InstalledModuleDeleteSpec,
} from './installed-module-queries.js';

export {
  createDatabasePool,
  type DatabasePool,
  type DatabaseClient,
  type QueryResult,
  type DatabasePoolOptions,
  type DatabaseDriver,
  type PgModule,
  type PgPoolConstructor,
} from './database-pool.js';

export {
  withTenantConnection,
  type TenantConnectionOptions,
} from './tenant-connection.js';

export {
  createInstalledModuleResolver,
  type ModuleAddress,
  type ModuleAddressResolver,
} from './module-address.js';
