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
const MAX_PAYLOAD_DEPTH = 64;

/** Own-property check (prototype-safe). */
function hasOwn(obj: object, key: string): boolean {
  try {
    return Object.prototype.hasOwnProperty.call(obj, key);
  } catch {
    return false;
  }
}

function fail(field: string, reason: string): Result<PromoteRequest, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

/**
 * Validates and deep-clones/freezes a payload in a single pass.
 * Recursively inspects objects and arrays for unsafe keys (__proto__, constructor, prototype),
 * non-standard prototypes, cycles, and maximum depth limits.
 * Protects against TOCTOU getter mutation and Proxy throws.
 */
function safeValidateAndClonePayload(
  root: unknown,
  visited: Set<object> = new Set<object>(),
  depth: number = 0,
): Result<unknown, ValidationError> {
  if (root === null || typeof root !== 'object') {
    return ok(root);
  }

  if (depth > MAX_PAYLOAD_DEPTH) {
    return fail('payload', 'unsafe_key');
  }

  if (visited.has(root)) {
    return fail('payload', 'unsafe_key');
  }
  visited.add(root);

  let proto: unknown;
  let ownNames: string[];
  try {
    proto = Object.getPrototypeOf(root);
    ownNames = Object.getOwnPropertyNames(root);
  } catch {
    return fail('payload', 'unsafe_key');
  }

  if (
    hasOwn(root, '__proto__') ||
    hasOwn(root, 'constructor') ||
    hasOwn(root, 'prototype')
  ) {
    return fail('payload', 'unsafe_key');
  }

  if (Array.isArray(root)) {
    if (proto !== Array.prototype) {
      return fail('payload', 'unsafe_key');
    }

    for (const key of ownNames) {
      if (UNSAFE_KEYS.has(key)) {
        return fail('payload', 'unsafe_key');
      }
    }

    const clonedArr: unknown[] = [];
    for (let i = 0; i < root.length; i++) {
      let val: unknown;
      try {
        val = root[i];
      } catch {
        return fail('payload', 'unsafe_key');
      }
      const res = safeValidateAndClonePayload(val, visited, depth + 1);
      if (!res.ok) {
        return res;
      }
      clonedArr.push(res.value);
    }

    if (ownNames.length !== root.length + 1) {
      for (const key of ownNames) {
        if (key === 'length' || /^\d+$/.test(key)) {
          continue;
        }
        let val: unknown;
        try {
          val = (root as unknown as Record<string, unknown>)[key];
        } catch {
          return fail('payload', 'unsafe_key');
        }
        if (val !== null && typeof val === 'object') {
          const res = safeValidateAndClonePayload(val, visited, depth + 1);
          if (!res.ok) {
            return res;
          }
        }
      }
    }

    return ok(Object.freeze(clonedArr));
  }

  if (proto !== Object.prototype && proto !== null) {
    return fail('payload', 'unsafe_key');
  }

  for (const key of ownNames) {
    if (UNSAFE_KEYS.has(key)) {
      return fail('payload', 'unsafe_key');
    }
  }

  const clone: Record<string, unknown> =
    proto === null ? Object.create(null) : {};

  for (const key of ownNames) {
    let val: unknown;
    let enumerable = true;
    try {
      const desc = Object.getOwnPropertyDescriptor(root, key);
      if (desc && desc.enumerable !== undefined) {
        enumerable = desc.enumerable;
      }
      val = (root as Record<string, unknown>)[key];
    } catch {
      return fail('payload', 'unsafe_key');
    }

    const res = safeValidateAndClonePayload(val, visited, depth + 1);
    if (!res.ok) {
      return res;
    }

    Object.defineProperty(clone, key, {
      value: res.value,
      writable: false,
      enumerable,
      configurable: false,
    });
  }

  try {
    const syms = Object.getOwnPropertySymbols(root);
    for (const sym of syms) {
      let val: unknown;
      try {
        val = (root as Record<symbol, unknown>)[sym];
      } catch {
        return fail('payload', 'unsafe_key');
      }
      if (val !== null && typeof val === 'object') {
        const res = safeValidateAndClonePayload(val, visited, depth + 1);
        if (!res.ok) {
          return res;
        }
      }
    }
  } catch {
    return fail('payload', 'unsafe_key');
  }

  return ok(Object.freeze(clone));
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

    const cloneResult = safeValidateAndClonePayload(rawPayload);
    if (!cloneResult.ok) {
      return cloneResult as Result<PromoteRequest, ValidationError>;
    }
    payload = cloneResult.value as Record<string, unknown>;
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
