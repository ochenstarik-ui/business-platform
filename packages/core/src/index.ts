/**
 * @krona/core
 * Shared kernel: Result, domain errors, ULID, Money, DateTime, actor,
 * permission checks, cursor paging, type-safe sort/filter specs,
 * domain events and idempotency, outbox delivery and retry policy,
 * money rounding / allocation / tax / FX, untrusted-input parsing / validation,
 * time intervals / work calendars / recurrence,
 * finite-state machines / guarded transitions,
 * identity normalization / match keys / name similarity,
 * tabular export (streaming CSV, formula-injection safety),
 * audit trail (field history, point-in-time, collapse, sensitive redaction),
 * order pricing (line totals, discounts, tax breakdown),
 * stock balances / reservation / lot consumption (FEFO|FIFO),
 * field value coercion by Entity Engine field type.
 * Pure TypeScript — no UI / DB / HTTP dependencies.
 */

export const KRONA_CORE_VERSION = '0.1.0';
export const KRONA_PLATFORM_NAME = 'Business Platform';

export {
  ok,
  err,
  isOk,
  isErr,
  map,
  mapErr,
  flatMap,
  unwrap,
  unwrapOr,
  type Ok,
  type Err,
  type Result,
} from './result.js';

export {
  collectResults,
  partitionResults,
} from './result-collect.js';

export {
  DomainError,
  ValidationError,
  NotFoundError,
  ConflictError,
  ForbiddenError,
  type DomainErrorCode,
  type DomainErrorDetails,
} from './errors.js';

export {
  generateUlid,
  isUlid,
  parseUlid,
  assertUlid,
  type Ulid,
} from './ulid.js';

export {
  money,
  addMoney,
  subMoney,
  compareMoney,
  toTransport,
  fromTransport,
  parseCurrencyCode,
  type Money,
  type MoneyTransport,
  type CurrencyCode,
} from './money.js';

export {
  roundDiv,
  roundMoney,
  validateRational,
  allocateMoney,
  allocateByWeights,
  taxExclusive,
  taxInclusive,
  convertMoney,
  type RoundingMode,
  type Rational,
  type TaxBreakdown,
} from './money-ops.js';


export {
  sumMoney,
} from './money-sum.js';

export {
  formatMoney,
  type FormatMoneyOptions,
} from './money-format.js';

export {
  parseMoney,
} from './money-parse.js';

export {
  CURRENCY_MINOR_UNITS,
  isKnownCurrency,
  getCurrencyDecimals,
} from './currency-registry.js';

export {
  minMoney,
  maxMoney,
  clampMoney,
} from './money-compare.js';

export {
  nowUtc,
  fromUnixMs,
  toUnixMs,
  parseUtcInstant,
  toRfc3339Utc,
  zonedParts,
  type UtcInstant,
  type ZonedParts,
} from './datetime.js';

export {
  permission,
  hasPermission,
  type Permission,
  type PermissionRequirement,
  type Role,
  type ActorContext,
} from './actor.js';

export {
  encodeCursor,
  decodeCursor,
  buildPage,
  type Cursor,
  type Page,
} from './paging.js';

export {
  sortBy,
  filterBy,
  type SortDirection,
  type SortSpec,
  type FilterOperator,
  type FilterSpec,
} from './query.js';

export {
  eventType,
  idempotencyKey,
  createDomainEvent,
  readDomainEvent,
  contentFingerprint,
  resolveIdempotency,
  buildIdempotencyRecord,
  type EventType,
  type IdempotencyKey,
  type DomainEvent,
  type CreateDomainEventInput,
  type IdempotencyRecord,
  type IdempotencyOutcome,
} from './events.js';

export {
  partitionKey,
  canTransition,
  assertTransition,
  DEFAULT_RETRY_POLICY,
  computeRetryDelayMs,
  validateRetryPolicy,
  createDeliveryRecord,
  beginSending,
  markDelivered,
  failDelivery,
  comparePartitionOrder,
  canDeliverInPartitionOrder,
  assertPartitionDeliveryOrder,
  sortByPartitionOrder,
  requeuePoisoned,
  type DeliveryState,
  type DeliveryErrorKind,
  type PartitionKey,
  type RetryPolicy,
  type DeliveryRecord,
  type CreateDeliveryRecordInput,
  type FailDeliveryInput,
  type RequeueOutcome,
  type RequeuePoisonedInput,
} from './outbox.js';

export {
  selectDeliveryBatch,
  type DeliveryBatchInput,
  type DeliveryBatch,
} from './delivery-batch.js';

export {
  planEventDelivery,
} from './event-delivery-plan.js';

export {
  derivePartitionKey,
  parsePartitionKey,
  type PartitionParts,
} from './partition.js';

export {
  DEFAULT_PARSE_LIMITS,
  stringSchema,
  intSchema,
  enumSchema,
  ulidSchema,
  currencyCodeSchema,
  moneyTransportSchema,
  utcInstantSchema,
  arraySchema,
  objectSchema,
  optionalSchema,
  parseUnknown,
  type ValidationIssue,
  type ParseLimits,
  type ParseOptions,
  type Schema,
  type StringOptions,
  type IntOptions,
  type ArrayOptions,
  type InferObject,
} from './validation.js';

export {
  localDate,
  localTime,
  compareLocalDate,
  localDatesEqual,
  addLocalDays,
  isoWeekday,
  localDateOfInstant,
  zonedLocalToUtc,
  emptyInterval,
  degenerateInterval,
  rangeInterval,
  intervalFromInstants,
  isEmptyInterval,
  containsInstant,
  containsInterval,
  intervalDurationMs,
  intersectIntervals,
  unionIntervals,
  differenceIntervals,
  normalizeIntervalSet,
  subtractIntervalSets,
  intervalSetDurationMs,
  validateWorkCalendar,
  isWorkingDate,
  workIntervalOnDate,
  workDurationMs,
  nextWorkingInstant,
  addWorkMs,
  addWorkHours,
  nextOccurrences,
  type LocalDate,
  type LocalTime,
  type DayTransfer,
  type WorkCalendar,
  type TimeInterval,
  type RangeInterval,
  type IntervalSet,
  type RecurrenceRule,
} from './time-scheduling.js';

export {
  defineStateMachine,
  fireTransition,
  canFire,
  isTerminal,
  type TransitionEffect,
  type TransitionSpec,
  type StateMachineSpec,
  type TransitionOutcome,
  type StateMachine,
  type EventsFromState,
} from './state-machine.js';

export {
  parseTabularData,
  previewImport,
  DEFAULT_IMPORT_LIMITS,
  type TabularDelimiter,
  type TabularParseOptions,
  type ImportLimits,
  type TabularRow,
  type TabularDataset,
  type BuiltinTransform,
  type ColumnTransformFn,
  type ColumnMapping,
  type ColumnMappings,
  type ImportError,
  type DuplicateKeyPolicy,
  type ImportPreviewInput,
  type ImportAction,
  type RejectedRow,
  type ImportPreviewSummary,
  type ImportPreviewResult,
} from './data-import.js';

export {
  normalizeEmail,
  normalizePhone,
  identityMatchKey,
  normalizeName,
  editDistance,
  nameSimilarity,
  findNameCandidates,
  type NormalizedEmail,
  type NormalizedPhone,
  type IdentityFields,
  type MatchKey,
  type NameSimilarityOptions,
  type NameCandidate,
} from './identity.js';

export {
  stringifyExportValue,
  neutralizeFormulaInjection,
  stripExportSafetyPrefix,
  escapeTabularField,
  exportTabular,
  exportTabularToString,
  type TabularExportColumn,
  type TabularExportOptions,
} from './data-export.js';

export {
  FIELD_ABSENT,
  fieldValue,
  isAbsent,
  isRedacted,
  fieldPresenceEquals,
  extractFieldChanges,
  sortAuditEvents,
  buildFieldHistory,
  reconstructRecordAt,
  groupHistoryByField,
  type FieldPresence,
  type RedactedPresence,
  type HistoryPresence,
  type FieldChangeInput,
  type NormalizedFieldChange,
  type AuditTrailOptions,
  type FieldHistoryEntry,
  type RecordSnapshot,
} from './audit-trail.js';

export {
  priceOrder,
  type PricingLineInput,
  type DiscountScope,
  type FixedDiscount,
  type PercentDiscount,
  type UnitPriceDiscount,
  type PricingDiscount,
  type TaxMode,
  type PricingOptions,
  type PricedLine,
  type PricingBreakdown,
} from './pricing.js';

export {
  parseUnitCode,
  quantity,
  stockBalance,
  available,
  reserve,
  releaseReserve,
  shipReserved,
  receive,
  consumeFromLots,
  sortLots,
  compareQty,
  addQty,
  subQty,
  type UnitCode,
  type Quantity,
  type StockBalance,
  type Lot,
  type LotPickPolicy,
  type ReserveOptions,
  type ReserveResult,
  type ConsumeFromLotsResult,
} from './inventory.js';

export {
  KRONA_FIELD_TYPES,
  type FieldType,
  CORE_FIELD_TYPES,
  KNOWN_TYPES,
  coerceFieldValue,
  type CoreFieldType,
} from './field-coerce.js';

export {
  formatFieldValue,
} from './field-format.js';

export {
  fieldValueToStorage,
  fieldValueFromStorage,
} from './field-value-storage.js';

export {
  applyFieldValidationRules,
} from './field-validation-rules.js';

export {
  DATE_RE,
  DATETIME_RE,
  isValidDateString,
  isValidDateTimeString,
} from './field-date-string.js';


export {
  validateFieldDefinition,
  type FieldDefinition,
} from './field-definition.js';

export {
  buildEntitySchema,
  type EntitySchema,
  type EntitySchemaField,
} from './entity-schema.js';

export {
  entitySchemaAllowedFields,
} from './entity-schema-allowed-fields.js';

export {
  buildSchemaFromFieldRows,
  type FieldDefinitionRow,
} from './entity-type-registry.js';

export {
  diffEntitySchema,
  type FieldChange,
  type EntitySchemaDiff,
} from './entity-schema-diff.js';


export {
  validateEntityRecord,
  type ValidatedRecord,
} from './entity-record.js';

export {
  migrateEntityRecord,
  type RecordMigrationLoss,
  type RecordMigration,
} from './entity-record-migrate.js';

export {
  DEFAULT_PASSWORD_POLICY,
  checkPasswordPolicy,
  resolvePasswordPolicy,
  type PasswordPolicy,
} from './password-policy.js';

export {
  TENANT_DOMAIN_MIN_LENGTH,
  TENANT_DOMAIN_MAX_LENGTH,
  RESERVED_TENANT_DOMAINS,
  normalizeTenantDomain,
} from './tenant-domain.js';

export {
  LOGIN_EMAIL_MAX_LENGTH,
  normalizeLoginEmail,
} from './login-email.js';

export {
  CYRILLIC_TO_LATIN,
  slugifyTenantDomain,
} from './tenant-domain-slug.js';

export {
  TENANT_DOMAIN_ADJECTIVES,
  TENANT_DOMAIN_NOUNS,
  type RandomInt,
  generateTenantDomain,
} from './tenant-domain-generator.js';

export {
  ONE_TIME_SECRET_BYTES,
  type RandomBytes,
  type IssuedOneTimeSecret,
  issueOneTimeSecret,
  hashOneTimeSecret,
  verifyOneTimeSecret,
} from './one-time-secret.js';

export {
  TOTP_SECRET_BYTES,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  generateTotpSecret,
  decodeTotpSecret,
  computeHotp,
  totpStep,
  verifyTotp,
  buildTotpUri,
} from './totp.js';

export {
  MFA_GRACE_PERIOD_MS,
  type MfaRequirement,
  resolveMfaRequirement,
} from './mfa-requirement.js';

export {
  RECOVERY_CODE_COUNT,
  RECOVERY_CODE_BYTES,
  type IssuedRecoveryCodes,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashRecoveryCode,
  verifyRecoveryCode,
} from './recovery-codes.js';

export {
  LOGIN_FLOW_TTL_MS,
  type LoginFlowState,
  type LoginFlowEvent,
  type LoginFlowContext,
  LOGIN_FLOW_MACHINE,
  stateAfterPassword,
  advanceLoginFlow,
  isLoginFlowExpired,
} from './login-flow.js';

export {
  MASK_PLACEHOLDER,
  maskLoginEmail,
} from './mask-login-email.js';

export {
  type TenantDomainKind,
  type TenantDomainRecord,
  type TenantPlan,
  type TenantDomainChange,
  planTenantDomainChange,
} from './tenant-domain-change.js';

export {
  INACTIVITY_LIMIT_UNPAID_MS,
  INACTIVITY_LIMIT_PAID_MS,
  INACTIVITY_WARNING_BEFORE_MS,
  type TenantLifecycleStatus,
  resolveTenantLifecycle,
} from './tenant-inactivity.js';

export {
  TRUSTED_DEVICE_TTL_MS,
  TRUSTED_DEVICE_MAX_PER_USER,
  type TrustedDeviceRecord,
  type TrustedDeviceDecision,
  hashDeviceFingerprint,
  decideSecondFactor,
  selectDevicesToForget,
} from './trusted-device.js';

export {
  describeSession,
  sortSessionDescriptors,
  type SessionRecord,
  type SessionStatus,
  type SessionDescriptor,
} from './session-descriptor.js';

export {
  LOGIN_EMAIL_CHANGE_TTL_MS,
  type LoginEmailChangeRequest,
  type LoginEmailChangeState,
  requestLoginEmailChange,
  resolveLoginEmailChangeState,
  confirmLoginEmailChange,
} from './login-email-change.js';

export {
  type RevocationCause,
  type RevocableSession,
  type RevocationPlan,
  planSessionRevocation,
  isSessionRevoked,
} from './session-revocation.js';

export {
  PASSWORD_HISTORY_DEPTH,
  PASSWORD_MIN_AGE_MS,
  type PasswordHistoryEntry,
  type PasswordChangeRejection,
  checkPasswordHistory,
} from './password-history.js';


export {
  INVITE_TTL_MS,
  INVITE_MAX_PENDING_PER_EMAIL,
  type InviteRole,
  type InviteRecord,
  type InviteState,
  issueInvite,
  resolveInviteState,
  acceptInvite,
  revokeInvite,
} from './organization-invite.js';

export {
  OWNERSHIP_TRANSFER_TTL_MS,
  type OrganizationMember,
  type OwnershipTransfer,
  type OwnershipTransferState,
  requestOwnershipTransfer,
  resolveOwnershipTransferState,
  applyOwnershipTransfer,
} from './ownership-transfer.js';

export {
  ATTACHMENT_RETENTION_MS,
  ATTACHMENT_TRASH_RETENTION_MS,
  ATTACHMENT_ORPHAN_GRACE_MS,
  type AttachmentRecord,
  type AttachmentDisposition,
  decideAttachmentDisposition,
  sumRetainedBytes,
} from './attachment-retention.js';

export {
  type RemovalCause,
  type MembershipRemoval,
  planMembershipRemoval,
  canRemoveMember,
} from './membership-removal.js';

export {
  type OrganizationRole,
  ORGANIZATION_ROLES,
  isOrganizationRole,
  roleRank,
  canAssignRole,
} from './role-assignment.js';

export {
  MEMBERSHIP_EVENT_TYPES,
  type MembershipEventKind,
  type MembershipEventType,
  type MembershipRole,
  type MembershipInvitedPayload,
  type MembershipAcceptedPayload,
  type MembershipLeftPayload,
  type MembershipRemovedPayload,
  type MembershipOwnershipTransferredPayload,
  type MembershipRoleChangedPayload,
  type MembershipEventPayloadByKind,
  buildMembershipEvent,
  isMembershipEvent,
  describeMembershipEvent,
} from './membership-events.js';

export {
  STORAGE_QUOTA_BYTES_BY_PLAN,
  STORAGE_QUOTA_FILES_BY_PLAN,
  STORAGE_QUOTA_WARN_RATIO,
  type StorageUsage,
  type QuotaVerdict,
  checkStorageQuota,
  remainingQuota,
} from './storage-quota.js';

export {
  PLAN_CHANGE_COOLDOWN_MS,
  type PlanChangeKind,
  type PlanChangeRefusal,
  type PlanChangeVerdict,
  evaluatePlanChange,
  describePlanChangeRefusal,
} from './plan-change.js';

export {
  type ExistingEntityType,
  type EntityConflictKind,
  type EntityConflict,
  type ModuleEntityPlan,
  type BuildModuleEntityPlanInput,
  buildModuleEntityPlan,
} from './module-entity-plan.js';

export {
  type DeclaredField,
  type FieldConflictKind,
  type FieldConflict,
  type ModuleFieldPlan,
  type BuildModuleFieldPlanInput,
  buildModuleFieldPlan,
} from './module-field-plan.js';

export {
  type DeclaredEntityFields,
  type ModuleInstallSummary,
  type BuildModuleInstallSummaryInput,
  buildModuleInstallSummary,
} from './module-install-summary.js';
export {
  IDENTIFIER_MAX_LENGTH,
  slugifyIdentifier,
  uniqueIdentifier,
} from './slugify-identifier.js';
export { isEntryModule } from './entry.js';
