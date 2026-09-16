/**
 * Plan change lifecycle and rules for tenant organizations.
 * FND-CORE-46
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { TenantPlan } from './tenant-domain-change.js';
import {
  STORAGE_QUOTA_BYTES_BY_PLAN,
  STORAGE_QUOTA_FILES_BY_PLAN,
} from './storage-quota.js';

/**
 * Cooldown period between consecutive plan changes (24 hours in milliseconds).
 */
export const PLAN_CHANGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/**
 * Direction of plan change.
 */
export type PlanChangeKind = 'upgrade' | 'downgrade';

/**
 * Reasons for plan change refusal.
 */
export type PlanChangeRefusal =
  | 'same_plan'
  | 'cooldown_active'
  | 'usage_exceeds_target_quota'
  | 'files_exceed_target_quota';

/**
 * Result of plan change evaluation.
 * - allowed: true when change is allowed, with kind and effective date
 * - allowed: false when change is rejected, with reason
 */
export type PlanChangeVerdict =
  | Readonly<{ allowed: true; kind: PlanChangeKind; effectiveAt: number }>
  | Readonly<{ allowed: false; reason: PlanChangeRefusal }>;

/**
 * Evaluates whether a plan change is allowed according to FND-CORE-46.
 * Performs strict validation in order, then applies plan change rules with defined priority.
 *
 * Validation order:
 * 1. currentPlan is valid (free or max)
 * 2. targetPlan is valid (free or max)
 * 3. usage is object with valid usedBytes (bigint >= 0) and fileCount (integer >= 0)
 * 4. requestedAt is finite integer
 * 5. lastChangeAt is null or finite integer, and not after requestedAt
 *
 * Plan change rules:
 * 1. Plans must differ (not same_plan)
 * 2. Cooldown check: less than 24h since last change (cooldown_active)
 * 3. Downgrade only: check usage doesn't exceed target quota (usage_exceeds_target_quota)
 * 4. Downgrade only: check file count doesn't exceed target quota (files_exceed_target_quota)
 * 5. Otherwise allowed with kind (upgrade/downgrade) and effectiveAt = requestedAt
 */
export function evaluatePlanChange(input: {
  readonly currentPlan: unknown;
  readonly targetPlan: unknown;
  readonly usage: unknown;
  readonly requestedAt: unknown;
  readonly lastChangeAt: unknown;
}): Result<PlanChangeVerdict, ValidationError> {
  // 1. currentPlan must be free or max
  if (input.currentPlan !== 'free' && input.currentPlan !== 'max') {
    return err(new ValidationError({ field: 'currentPlan', reason: 'invalid_value' }));
  }

  // 2. targetPlan must be free or max
  if (input.targetPlan !== 'free' && input.targetPlan !== 'max') {
    return err(new ValidationError({ field: 'targetPlan', reason: 'invalid_value' }));
  }

  // 3. usage must be object with valid usedBytes (bigint >= 0) and fileCount (integer >= 0)
  if (
    input.usage === null ||
    typeof input.usage !== 'object' ||
    Array.isArray(input.usage)
  ) {
    return err(new ValidationError({ field: 'usage', reason: 'invalid_type' }));
  }

  const usage = input.usage as Record<string, unknown>;

  if (typeof usage.usedBytes !== 'bigint' || usage.usedBytes < 0n) {
    return err(new ValidationError({ field: 'usage', reason: 'invalid_type' }));
  }

  if (
    typeof usage.fileCount !== 'number' ||
    !Number.isInteger(usage.fileCount) ||
    usage.fileCount < 0
  ) {
    return err(new ValidationError({ field: 'usage', reason: 'invalid_type' }));
  }

  // 4. requestedAt must be finite integer
  if (
    typeof input.requestedAt !== 'number' ||
    !Number.isFinite(input.requestedAt) ||
    !Number.isInteger(input.requestedAt)
  ) {
    return err(new ValidationError({ field: 'requestedAt', reason: 'invalid_type' }));
  }

  // 5. lastChangeAt must be null or finite integer, and not after requestedAt
  if (input.lastChangeAt !== null) {
    if (
      typeof input.lastChangeAt !== 'number' ||
      !Number.isFinite(input.lastChangeAt) ||
      !Number.isInteger(input.lastChangeAt)
    ) {
      return err(new ValidationError({ field: 'lastChangeAt', reason: 'invalid_type' }));
    }

    if (input.lastChangeAt > input.requestedAt) {
      return err(new ValidationError({ field: 'lastChangeAt', reason: 'invalid_value' }));
    }
  }

  const currentPlan = input.currentPlan as TenantPlan;
  const targetPlan = input.targetPlan as TenantPlan;
  const requestedAt = input.requestedAt;
  const lastChangeAt = input.lastChangeAt as number | null;
  const usedBytes = usage.usedBytes;
  const fileCount = usage.fileCount;

  // Rule 1: Plans must differ
  if (currentPlan === targetPlan) {
    return ok(
      Object.freeze({
        allowed: false as const,
        reason: 'same_plan' as const,
      }),
    );
  }

  // Rule 2: Cooldown check - if last change exists, at least PLAN_CHANGE_COOLDOWN_MS must have passed
  if (lastChangeAt !== null) {
    const timeSinceLastChange = requestedAt - lastChangeAt;
    if (timeSinceLastChange < PLAN_CHANGE_COOLDOWN_MS) {
      return ok(
        Object.freeze({
          allowed: false as const,
          reason: 'cooldown_active' as const,
        }),
      );
    }
  }

  // Determine upgrade vs downgrade
  const isUpgrade = currentPlan === 'free' && targetPlan === 'max';

  // Rules 3-4: Downgrade only - check usage constraints
  if (!isUpgrade) {
    // Downgrade case: free -> max is upgrade, max -> free is downgrade
    // Target quota: what the target plan allows
    const targetQuotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN[targetPlan];
    const targetQuotaFiles = STORAGE_QUOTA_FILES_BY_PLAN[targetPlan];

    // Rule 3: Check if used bytes exceed target quota
    if (usedBytes > targetQuotaBytes) {
      return ok(
        Object.freeze({
          allowed: false as const,
          reason: 'usage_exceeds_target_quota' as const,
        }),
      );
    }

    // Rule 4: Check if file count exceeds target quota
    if (fileCount > targetQuotaFiles) {
      return ok(
        Object.freeze({
          allowed: false as const,
          reason: 'files_exceed_target_quota' as const,
        }),
      );
    }
  }

  // Rule 5: Otherwise allowed
  const kind: PlanChangeKind = isUpgrade ? 'upgrade' : 'downgrade';

  return ok(
    Object.freeze({
      allowed: true as const,
      kind,
      effectiveAt: requestedAt,
    }),
  );
}

/**
 * Provides a human-readable description of a plan change refusal reason.
 * Returns Russian text suitable for UI display.
 */
export function describePlanChangeRefusal(reason: unknown): Result<string, ValidationError> {
  const descriptions: Record<PlanChangeRefusal, string> = {
    same_plan: 'Текущий тариф совпадает с целевым',
    cooldown_active: 'Слишком мало времени прошло с последней смены тарифа',
    usage_exceeds_target_quota: 'Занятое место превышает квоту целевого тарифа',
    files_exceed_target_quota: 'Число файлов превышает предел целевого тарифа',
  };

  if (
    reason !== 'same_plan' &&
    reason !== 'cooldown_active' &&
    reason !== 'usage_exceeds_target_quota' &&
    reason !== 'files_exceed_target_quota'
  ) {
    return err(new ValidationError({ field: 'reason', reason: 'invalid_value' }));
  }

  return ok(descriptions[reason as PlanChangeRefusal]);
}
