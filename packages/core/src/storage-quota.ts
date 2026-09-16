/**
 * Storage quota and usage rules for tenant organizations.
 * FND-CORE-44
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { TenantPlan } from './tenant-domain-change.js';

/**
 * Storage quota in bytes by tenant plan.
 * Mapping: free = 1GB, max = 500GB
 */
export const STORAGE_QUOTA_BYTES_BY_PLAN: Readonly<Record<TenantPlan, bigint>> = Object.freeze({
  free: 1n * 1024n * 1024n * 1024n, // 1 GB
  max: 500n * 1024n * 1024n * 1024n, // 500 GB
});

/**
 * Storage quota in file count by tenant plan.
 * Mapping: free = 1000, max = 500000
 */
export const STORAGE_QUOTA_FILES_BY_PLAN: Readonly<Record<TenantPlan, number>> = Object.freeze({
  free: 1000,
  max: 500000,
});

/**
 * Warning threshold: return 'warning' when usage ratio >= this value.
 */
export const STORAGE_QUOTA_WARN_RATIO = 0.9;

/**
 * Current storage usage snapshot.
 */
export type StorageUsage = Readonly<{
  usedBytes: bigint;
  fileCount: number;
}>;

/**
 * Result of storage quota check.
 * - ok: within quota, with usage ratio as decimal (0.0 to 1.0)
 * - warning: approaching quota (ratio >= STORAGE_QUOTA_WARN_RATIO)
 * - exceeded: quota limit breached (by bytes or by file count)
 */
export type QuotaVerdict =
  | { readonly status: 'ok'; readonly usedRatio: number }
  | { readonly status: 'warning'; readonly usedRatio: number }
  | { readonly status: 'exceeded'; readonly reason: 'bytes' | 'files' };

/**
 * Checks storage quota compliance for a tenant organization.
 * Performs strict validation in order, then applies quota rules with defined priority.
 *
 * Validation order:
 * 1. usage is object (not array, not null)
 * 2. usedBytes is bigint and >= 0
 * 3. fileCount is integer and >= 0
 * 4. plan is valid (TenantPlan)
 *
 * Quota check priority:
 * 1. File count exceeded → exceeded + 'files'
 * 2. Bytes exceeded → exceeded + 'bytes'
 * 3. Usage ratio >= STORAGE_QUOTA_WARN_RATIO → warning
 * 4. Otherwise → ok
 */
export function checkStorageQuota(input: {
  readonly usage: unknown;
  readonly plan: unknown;
}): Result<QuotaVerdict, ValidationError> {
  // 1. usage not object or is array → invalid_type
  if (
    input.usage === null ||
    typeof input.usage !== 'object' ||
    Array.isArray(input.usage)
  ) {
    return err(new ValidationError({ field: 'usage', reason: 'invalid_type' }));
  }

  const usage = input.usage as Record<string, unknown>;

  // 2. usedBytes not bigint or negative → invalid_value
  if (typeof usage.usedBytes !== 'bigint' || usage.usedBytes < 0n) {
    return err(new ValidationError({ field: 'usedBytes', reason: 'invalid_value' }));
  }

  // 3. fileCount not integer or negative → invalid_value
  if (
    typeof usage.fileCount !== 'number' ||
    !Number.isInteger(usage.fileCount) ||
    usage.fileCount < 0
  ) {
    return err(new ValidationError({ field: 'fileCount', reason: 'invalid_value' }));
  }

  // 4. plan not valid TenantPlan → invalid_value
  if (input.plan !== 'free' && input.plan !== 'max') {
    return err(new ValidationError({ field: 'plan', reason: 'invalid_value' }));
  }

  const plan = input.plan as TenantPlan;
  const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN[plan];
  const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN[plan];

  // Priority 1: File count exceeded
  if (usage.fileCount >= quotaFiles) {
    return ok(
      Object.freeze({
        status: 'exceeded' as const,
        reason: 'files' as const,
      }),
    );
  }

  // Priority 2: Bytes exceeded
  if (usage.usedBytes >= quotaBytes) {
    return ok(
      Object.freeze({
        status: 'exceeded' as const,
        reason: 'bytes' as const,
      }),
    );
  }

  // Priority 3-4: Calculate usage ratio and determine status
  // Calculate ratio as bigint in ten-thousandths (0.0001 = 1 part in 10000)
  // Then convert to decimal number: ten-thousandths / 10000 = decimal 0.0 to 1.0
  const ratioTenThousandths = (usage.usedBytes * 10000n) / quotaBytes;
  const usedRatio = Number(ratioTenThousandths) / 10000;

  if (usedRatio >= STORAGE_QUOTA_WARN_RATIO) {
    return ok(
      Object.freeze({
        status: 'warning' as const,
        usedRatio,
      }),
    );
  }

  return ok(
    Object.freeze({
      status: 'ok' as const,
      usedRatio,
    }),
  );
}

/**
 * Calculates remaining quota for a tenant organization.
 * Returns 0 if quota is already exceeded (never negative).
 * Performs same validation as checkStorageQuota.
 */
export function remainingQuota(input: {
  readonly usage: unknown;
  readonly plan: unknown;
}): Result<Readonly<{ bytes: bigint; files: number }>, ValidationError> {
  // 1. usage not object or is array → invalid_type
  if (
    input.usage === null ||
    typeof input.usage !== 'object' ||
    Array.isArray(input.usage)
  ) {
    return err(new ValidationError({ field: 'usage', reason: 'invalid_type' }));
  }

  const usage = input.usage as Record<string, unknown>;

  // 2. usedBytes not bigint or negative → invalid_value
  if (typeof usage.usedBytes !== 'bigint' || usage.usedBytes < 0n) {
    return err(new ValidationError({ field: 'usedBytes', reason: 'invalid_value' }));
  }

  // 3. fileCount not integer or negative → invalid_value
  if (
    typeof usage.fileCount !== 'number' ||
    !Number.isInteger(usage.fileCount) ||
    usage.fileCount < 0
  ) {
    return err(new ValidationError({ field: 'fileCount', reason: 'invalid_value' }));
  }

  // 4. plan not valid TenantPlan → invalid_value
  if (input.plan !== 'free' && input.plan !== 'max') {
    return err(new ValidationError({ field: 'plan', reason: 'invalid_value' }));
  }

  const plan = input.plan as TenantPlan;
  const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN[plan];
  const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN[plan];

  // Calculate remaining bytes: max(0, quota - used)
  const remainingBytes =
    usage.usedBytes >= quotaBytes ? 0n : quotaBytes - usage.usedBytes;

  // Calculate remaining files: max(0, quota - used)
  const remainingFiles =
    usage.fileCount >= quotaFiles ? 0 : quotaFiles - usage.fileCount;

  return ok(
    Object.freeze({
      bytes: remainingBytes,
      files: remainingFiles,
    }),
  );
}
