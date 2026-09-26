import { isEntryModule } from '@krona/core';

export {
  assertJsonAccept,
  assertJsonContentType,
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  DomainRequiredError,
  isBuiltinRoute,
  NotAcceptableError,
  sendNotAcceptableError,
  sourceAddress,
  startApi,
  UnsupportedMediaTypeError,
  type BuiltinRouteRoot,
} from './server.js';
export {
  buildCaddyApiPaths,
  buildCaddyApiPathDirective,
  renderCaddyfile,
  syncCaddyfile,
  verifyCaddyfileRoutes,
  type CaddyfileSyncResult,
  type CaddyfileVerificationResult,
} from './caddy.js';
export {
  resolveModuleHostFromEnvironment,
  ModuleHostStartupError,
  MODULES_CONFIG_ENV,
  MODULES_FILE_ENV,
  type ResolveModuleHostOptions,
} from './module-host-env.js';
export {
  createModuleDispatcher,
  dispatchToModule,
  forwardRequestToModule,
  type ForwardToModuleOptions,
  type ModuleAddressResolver,
  type ModuleDispatchFailureRecord,
  type ModuleDispatchFetch,
  type ModuleDispatchLogger,
  type ModuleDispatchOptions,
  type ModuleDispatchRequest,
  type ModuleDispatchResponse,
} from './module-dispatch.js';
export { cleanPrefix } from './module-prefix.js';
export { requireJsonAccept } from './json-accept.js';
export {
  negotiateLocale,
  parseAcceptLanguage,
  type LanguageRange,
  type NegotiateLocaleOptions,
} from './accept-language.js';
export { requireJsonContentType } from './content-type.js';
export { requirePermission } from './authorization.js';
export { resolveActorRole } from './actor-role.js';
export { AuthorizedActionExecutor, type AuditTarget } from './audit.js';
export {
  COMPANY_FIELDS,
  CompaniesService,
  parseCompanyListOptions,
  type Company,
  type CompanyField,
  type CompanyListOptions,
  type CompanyWrite,
} from './companies.js';
export {
  CONTACT_FIELDS,
  ContactsService,
  parseContactListOptions,
  type Contact,
  type ContactField,
  type ContactListOptions,
  type ContactWrite,
} from './contacts.js';
export {
  INVITE_FIELDS,
  InvitesService,
  parseInviteListOptions,
  type AcceptInviteInput,
  type Invite,
  type InviteField,
  type InviteListOptions,
  type InviteWithSecret,
  type InviteWrite,
  type RevokeInviteInput,
} from './invites.js';
export {
  MEMBER_FIELDS,
  MembersService,
  parseMemberListOptions,
  type ChangeMemberRoleInput,
  type Member,
  type MemberField,
  type MemberListOptions,
  type RemoveMemberInput,
} from './members.js';
export {
  normalizeRoleName,
  normalizeRolePermissions,
  OWNER_ROLE_NAME,
  parseRoleListOptions,
  READ_ROLES,
  ROLE_FIELDS,
  ROLE_PERMISSIONS,
  RolesService,
  WRITE_ROLES,
  type RemoveRoleInput,
  type Role,
  type RoleField,
  type RoleListOptions,
  type RoleWrite,
  type UpdateRoleInput,
} from './roles.js';
export {
  buildEntityRecordOutboxInsert,
  sanitizeEventPayloadFields,
  ENTITY_RECORD_CREATED_EVENT,
  ENTITY_RECORD_DELETED_EVENT,
  ENTITY_RECORD_PERMISSIONS,
  ENTITY_RECORD_UPDATED_EVENT,
  EntityRecordsService,
  parseEntityRecordListOptions,
  READ_ENTITY_RECORDS,
  WRITE_ENTITY_RECORDS,
  type BuildEntityRecordOutboxInsertSpec,
  type CreateEntityRecordInput,
  type DeleteEntityRecordInput,
  type EntityRecord,
  type EntityRecordChangeKind,
  type EntityRecordEventPayload,
  type EntityRecordEventType,
  type EntityRecordListOptions,
  type EntityRecordPage,
  type UpdateEntityRecordInput,
} from './entity-records.js';
export {
  EntityTypesService,
  READ_ENTITY_TYPES,
  ENTITY_TYPE_PERMISSIONS,
  ENTITY_TYPE_SLUG_REGEX,
  SlugTakenError,
  isUniqueViolation,
  type EntityType,
  type EntityTypeListOptions,
  type CreateEntityTypeInput,
  type CreatedEntityType,
} from './entity-types.js';
export {
  FieldDefinitionsService,
  READ_FIELD_DEFINITIONS,
  WRITE_FIELD_DEFINITIONS,
  FIELD_DEFINITION_PERMISSIONS,
  type FieldDefinitionRecord,
  type FieldDefinitionListOptions,
  type CreateFieldDefinitionInput,
  type UpdateFieldDefinitionInput,
} from './field-definitions.js';
export {
  ModuleSettingsService,
  READ_MODULE_SETTINGS,
  WRITE_MODULE_SETTINGS,
  MODULE_SETTINGS_PERMISSIONS,
  PERMISSION_SETTINGS_READ,
  PERMISSION_SETTINGS_WRITE,
  type ModuleSettingsServiceOptions,
  type ModuleSettingsManifests,
} from './module-settings.js';
export {
  INSTALLED_MODULE_STATES,
  isInstalledModuleState,
  isTenantOwner,
  ModuleInstallConflictError,
  ModuleInvalidInputError,
  MODULE_PERMISSIONS,
  ModulesService,
  READ_MODULES,
  requireSettingsRead,
  requireTenantOwner,
  type InstalledModuleRecord,
  type InstalledModuleState,
  type InstallModuleInput,
  type ModuleConflictItem,
  type RemoveModuleInput,
  type SetModuleStateInput,
} from './modules.js';
export {
  DashboardService,
  dashboardOptionsFromEnvironment,
  parseDashboardQuery,
  resolveDashboardPeriod,
  type DashboardBranch,
  type DashboardData,
  type DashboardMetric,
  type DashboardPeriod,
  type DashboardPeriodRange,
  type DashboardQueryOptions,
  type DashboardRecentOrder,
  type DashboardServiceOptions,
} from './dashboard.js';
export {
  HistoryService,
  parseHistoryListOptions,
  type HistoryEntityType,
  type HistoryListOptions,
} from './history.js';
export {
  ORDER_EVENTS,
  ORDER_STATES,
  ORDER_STATE_MACHINE_SPEC,
  OrdersService,
  parseOrderListOptions,
  type CustomerType,
  type Order,
  type OrderEvent,
  type OrderLine,
  type OrderListOptions,
  type OrderState,
} from './orders.js';
export {
  getRequestContext,
  runWithRequestContext,
  type RequestContext,
} from './request-context.js';
export { ApplicationTransaction, type SqlClient, type TransactionClient } from './transaction.js';
export { SessionService, type SessionSubject, type SessionTokens } from './session.js';
export {
  hashPassword,
  InvalidCredentialsError,
  PasswordAuthenticationService,
  passwordAuthenticationOptionsFromEnvironment,
  passwordHashOptionsFromEnvironment,
  type LoginResult,
  type LoginUser,
  type PasswordAuthDependencies,
  type PasswordAuthenticationOptions,
  type PasswordHashOptions,
  type TenantLoginMfaRequiredResult,
  type TenantLoginResult,
  type TenantLoginSessionResult,
} from './password-auth.js';
export {
  findTenantLoginPrincipal,
  type LoginPrincipalRow,
  type TenantLoginPrincipalCriteria,
} from './login-principal.js';
export {
  LOGIN_CHALLENGE_MAX_FAILURES,
  LoginChallengeService,
  type LoginChallengeServiceDeps,
} from './login-challenge.js';
export {
  buildBootstrapPlan,
  type BootstrapAdminInput,
  type BootstrapIds,
  type BootstrapPlan,
  type BootstrapStatement,
} from './db/bootstrap-plan.js';
export {
  BOOTSTRAP_MAX_ATTEMPTS,
  runBootstrap,
  type BootstrapRunDeps,
  type BootstrapRunInput,
  type BootstrapRunResult,
} from './db/bootstrap-run.js';
export {
  TenantDomainLookupService,
  TenantNotFoundError,
  type TenantDomainLookupDeps,
  type TenantDomainLookupOptions,
  type TenantDomainLookupResult,
  tenantDomainLookupOptionsFromEnvironment,
} from './tenant-domain-lookup.js';
export {
  MfaSecretStore,
  type MfaSecretRecord,
} from './mfa-secret-store.js';
export {
  MfaEnrollmentService,
} from './mfa-enrollment.js';
export {
  parseTrustedProxies,
  trustedProxiesFromEnvironment,
  TRUSTED_PROXY_IPS_ENV,
} from './trusted-proxy.js';
export {
  readPasswordFromStdin,
  readPasswordWithConfirmationFromStdin,
  runBootstrapCli,
} from './db/bootstrap-cli.js';
export {
  REQUIRED_START_API_ENV_VARS,
  type RequiredStartApiEnvVar,
  ComposeEnvironmentError,
  extractApiEnvironmentVariables,
  verifyComposeEnvironment,
} from './compose-env.js';

export {
  BASE_DIRECTORIES,
  seedBaseDirectories,
  runSeedBaseDirectoriesCli,
  type BaseDirectory,
  type BaseDirectoryField,
  type BaseDirectoryFieldSpec,
  type BaseDirectorySpec,
  type SeedBaseDirectoriesOptions,
  type SeedBaseDirectoriesResult,
  type SeededEntityTypeInfo,
} from './base-directories.js';

export {
  mapRow,
  mapRows,
  rowsFrom,
  type MappedRows,
  type SkippedRow,
} from './row-mapper.js';

export {
  positiveLimit,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  type PositiveLimitOptions,
  type PaginationOptions,
  type Pagination,
  parsePagination,
} from './pagination.js';
export { optionalText } from './optional-text.js';
export { positiveInteger } from './positive-integer.js';


export const API_APP_NAME = 'krona-api';
export * from './permissions.js';
export { isEntryModule } from '@krona/core';

if (isEntryModule(import.meta.url, process.argv)) {
  void import('./server.js').then(({ startApi }) => startApi());
}
