/**
 * Platform Block Contract — validatePromoteRequest.
 * Validates untrusted promote requests between blocks.
 * Returns Result — never throws for expected invalid input.
 */

import { type Result, ok, err, ValidationError } from '@krona/core';
import { type PromoteRequest } from './BlockContract.js';
import { PROMOTE_TARGET_RE } from './validate-manifest.js';

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Own-property check (prototype-safe). */
function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function fail(field: string, reason: string): Result<PromoteRequest, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function containsUnsafeKey(obj: object): boolean {
  if (
    hasOwn(obj, '__proto__') ||
    hasOwn(obj, 'constructor') ||
    hasOwn(obj, 'prototype')
  ) {
    return true;
  }
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (UNSAFE_KEYS.has(key)) {
      return true;
    }
  }
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) {
    return true;
  }
  return false;
}

function deepFreezeClone<T>(val: T): T {
  if (val === null || typeof val !== 'object') {
    return val;
  }
  if (Array.isArray(val)) {
    const clonedArr = val.map(deepFreezeClone);
    return Object.freeze(clonedArr) as unknown as T;
  }
  const clone: Record<string, unknown> =
    Object.getPrototypeOf(val) === null ? Object.create(null) : {};
  for (const key of Object.keys(val)) {
    if (hasOwn(val as object, key)) {
      Object.defineProperty(clone, key, {
        value: deepFreezeClone((val as Record<string, unknown>)[key]),
        writable: false,
        enumerable: true,
        configurable: false,
      });
    }
  }
  return Object.freeze(clone) as T;
}

export function validatePromoteRequest(
  input: unknown,
  allowedTargets: readonly string[],
): Result<PromoteRequest, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('request', 'invalid_type');
  }

  if (!Array.isArray(allowedTargets)) {
    return fail('allowedTargets', 'invalid_type');
  }

  const obj = input as Record<string, unknown>;

  if (!hasOwn(obj, 'sourceType')) {
    return fail('sourceType', 'invalid_format');
  }
  const sourceType = obj.sourceType;
  if (typeof sourceType !== 'string' || !PROMOTE_TARGET_RE.test(sourceType)) {
    return fail('sourceType', 'invalid_format');
  }

  if (!hasOwn(obj, 'sourceId')) {
    return fail('sourceId', 'invalid_value');
  }
  const sourceId = obj.sourceId;
  if (
    typeof sourceId !== 'string' ||
    sourceId.length === 0 ||
    sourceId.length > 200 ||
    sourceId.trim() !== sourceId
  ) {
    return fail('sourceId', 'invalid_value');
  }

  if (!hasOwn(obj, 'target')) {
    return fail('target', 'invalid_format');
  }
  const target = obj.target;
  if (typeof target !== 'string' || !PROMOTE_TARGET_RE.test(target)) {
    return fail('target', 'invalid_format');
  }

  if (target === sourceType) {
    return fail('target', 'same_type');
  }

  if (!allowedTargets.includes(target)) {
    return fail('target', 'target_not_allowed');
  }

  let idempotencyKey: string | undefined = undefined;
  if (hasOwn(obj, 'idempotencyKey') && obj.idempotencyKey !== undefined) {
    const rawKey = obj.idempotencyKey;
    if (typeof rawKey !== 'string' || !IDEMPOTENCY_KEY_RE.test(rawKey)) {
      return fail('idempotencyKey', 'invalid_value');
    }
    idempotencyKey = rawKey;
  }

  let payload: Record<string, unknown> | undefined = undefined;
  if (hasOwn(obj, 'payload') && obj.payload !== undefined) {
    const rawPayload = obj.payload;
    if (rawPayload === null || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return fail('payload', 'invalid_type');
    }
    if (containsUnsafeKey(rawPayload)) {
      return fail('payload', 'unsafe_key');
    }
    payload = deepFreezeClone(rawPayload as Record<string, unknown>);
  }

  const result: PromoteRequest = {
    sourceType,
    sourceId,
    target,
  };

  if (idempotencyKey !== undefined) {
    result.idempotencyKey = idempotencyKey;
  }

  if (payload !== undefined) {
    result.payload = payload;
  }

  return ok(Object.freeze(result));
}
