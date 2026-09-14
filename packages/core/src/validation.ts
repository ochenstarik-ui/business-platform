/**
 * Parse untrusted `unknown` into typed values.
 * Collects all field issues (with paths); never throws on the first bad field.
 * Pure TypeScript — no validation libraries.
 */

import { ValidationError } from './errors.js';
import { fromTransport, parseCurrencyCode, type CurrencyCode, type Money, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';
import { parseUlid, type Ulid } from './ulid.js';
import { parseUtcInstant, type UtcInstant } from './datetime.js';

export type ValidationIssue = {
  readonly path: string;
  readonly reason: string;
};

export type ParseLimits = {
  /** Max nesting depth (root = 0). */
  readonly maxDepth: number;
  /** Max visited nodes (objects, arrays, and leaves). */
  readonly maxNodes: number;
};

export const DEFAULT_PARSE_LIMITS: ParseLimits = Object.freeze({
  maxDepth: 32,
  maxNodes: 10_000,
});

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ParseOptions = {
  readonly limits?: ParseLimits;
};

type ParseCtx = {
  path: string;
  depth: number;
  nodes: number;
  limits: ParseLimits;
  issues: ValidationIssue[];
};

export type Schema<T> = {
  readonly parse: (input: unknown, options?: ParseOptions) => Result<T, ValidationError>;
};

function rootCtx(options?: ParseOptions): ParseCtx {
  return {
    path: '',
    depth: 0,
    nodes: 0,
    limits: options?.limits ?? DEFAULT_PARSE_LIMITS,
    issues: [],
  };
}

function childPath(parent: string, key: string | number): string {
  if (typeof key === 'number') {
    return parent === '' ? `[${key}]` : `${parent}[${key}]`;
  }
  return parent === '' ? key : `${parent}.${key}`;
}

function issue(ctx: ParseCtx, reason: string, path = ctx.path): void {
  ctx.issues.push({ path: path === '' ? '(root)' : path, reason });
}

function bumpNode(ctx: ParseCtx): boolean {
  ctx.nodes += 1;
  if (ctx.nodes > ctx.limits.maxNodes) {
    issue(ctx, 'too_many_nodes', ctx.path === '' ? '(root)' : ctx.path);
    return false;
  }
  return true;
}

function checkDepth(ctx: ParseCtx): boolean {
  if (ctx.depth > ctx.limits.maxDepth) {
    issue(ctx, 'too_deep');
    return false;
  }
  return true;
}

function finish<T>(ctx: ParseCtx, value: T | undefined): Result<T, ValidationError> {
  if (ctx.issues.length > 0) {
    return err(new ValidationError({ issues: ctx.issues.slice() }));
  }
  // When issues are empty, `_parse` either returned a value or an intentional
  // `undefined` (optional root). Cast is safe for the caller’s T.
  return ok(value as T);
}

function runSchema<T>(
  schema: InternalSchema<T>,
  input: unknown,
  options?: ParseOptions,
): Result<T, ValidationError> {
  const ctx = rootCtx(options);
  if (!bumpNode(ctx) || !checkDepth(ctx)) {
    return finish(ctx, undefined as T | undefined);
  }
  const value = schema._parse(input, ctx);
  return finish(ctx, value);
}

type InternalSchema<T> = {
  readonly _parse: (input: unknown, ctx: ParseCtx) => T | undefined;
  readonly parse: (input: unknown, options?: ParseOptions) => Result<T, ValidationError>;
};

function schemaOf<T>(parseInner: (input: unknown, ctx: ParseCtx) => T | undefined): Schema<T> {
  const internal: InternalSchema<T> = {
    _parse: parseInner,
    parse(input, options) {
      return runSchema(internal, input, options);
    },
  };
  return internal;
}

export type StringOptions = {
  readonly minLength?: number;
  readonly maxLength?: number;
};

export function stringSchema(options: StringOptions = {}): Schema<string> {
  const { minLength, maxLength } = options;
  return schemaOf((input, ctx) => {
    if (typeof input !== 'string') {
      issue(ctx, 'expected_string');
      return undefined;
    }
    if (minLength !== undefined && input.length < minLength) {
      issue(ctx, 'string_too_short');
      return undefined;
    }
    if (maxLength !== undefined && input.length > maxLength) {
      issue(ctx, 'string_too_long');
      return undefined;
    }
    return input;
  });
}

export type IntOptions = {
  readonly min?: number;
  readonly max?: number;
};

/** Finite integer (rejects float / NaN / Infinity). */
export function intSchema(options: IntOptions = {}): Schema<number> {
  const { min, max } = options;
  return schemaOf((input, ctx) => {
    if (typeof input !== 'number' || !Number.isFinite(input) || !Number.isInteger(input)) {
      issue(ctx, 'expected_int');
      return undefined;
    }
    if (min !== undefined && input < min) {
      issue(ctx, 'int_too_small');
      return undefined;
    }
    if (max !== undefined && input > max) {
      issue(ctx, 'int_too_large');
      return undefined;
    }
    return input;
  });
}

export function enumSchema<const T extends readonly string[]>(
  values: T,
): Schema<T[number]> {
  const allowed = new Set<string>(values);
  return schemaOf((input, ctx) => {
    if (typeof input !== 'string' || !allowed.has(input)) {
      issue(ctx, 'invalid_enum');
      return undefined;
    }
    return input as T[number];
  });
}

export function ulidSchema(): Schema<Ulid> {
  return schemaOf((input, ctx) => {
    if (typeof input !== 'string') {
      issue(ctx, 'expected_string');
      return undefined;
    }
    const parsed = parseUlid(input);
    if (!parsed.ok) {
      issue(ctx, 'invalid_ulid');
      return undefined;
    }
    return parsed.value;
  });
}

export function currencyCodeSchema(): Schema<CurrencyCode> {
  return schemaOf((input, ctx) => {
    if (typeof input !== 'string') {
      issue(ctx, 'expected_string');
      return undefined;
    }
    const parsed = parseCurrencyCode(input);
    if (!parsed.ok) {
      issue(ctx, 'invalid_iso4217');
      return undefined;
    }
    return parsed.value;
  });
}

export function moneyTransportSchema(): Schema<Money> {
  return schemaOf((input, ctx) => {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      issue(ctx, 'expected_object');
      return undefined;
    }
    const obj = input as Record<string, unknown>;
    for (const key of Object.keys(obj)) {
      if (FORBIDDEN_KEYS.has(key)) {
        issue(ctx, 'forbidden_key', childPath(ctx.path, key));
        return undefined;
      }
    }
    const amount = obj.amount_minor;
    const currency = obj.currency_code;
    let failed = false;
    if (typeof amount !== 'string') {
      issue(ctx, 'expected_string', childPath(ctx.path, 'amount_minor'));
      failed = true;
    }
    if (typeof currency !== 'string') {
      issue(ctx, 'expected_string', childPath(ctx.path, 'currency_code'));
      failed = true;
    }
    for (const key of Object.keys(obj)) {
      if (key !== 'amount_minor' && key !== 'currency_code') {
        issue(ctx, 'unexpected_field', childPath(ctx.path, key));
        failed = true;
      }
    }
    if (failed || typeof amount !== 'string' || typeof currency !== 'string') {
      return undefined;
    }
    const transport: MoneyTransport = { amount_minor: amount, currency_code: currency };
    const parsed = fromTransport(transport);
    if (!parsed.ok) {
      const reason =
        typeof parsed.error.details?.reason === 'string'
          ? parsed.error.details.reason
          : 'invalid_money';
      const field =
        typeof parsed.error.details?.field === 'string'
          ? parsed.error.details.field
          : 'amount_minor';
      issue(ctx, reason, childPath(ctx.path, field));
      return undefined;
    }
    return parsed.value;
  });
}

/** ISO-8601 / RFC-3339 instant string → UtcInstant. */
export function utcInstantSchema(): Schema<UtcInstant> {
  return schemaOf((input, ctx) => {
    if (typeof input !== 'string') {
      issue(ctx, 'expected_string');
      return undefined;
    }
    const parsed = parseUtcInstant(input);
    if (!parsed.ok) {
      issue(ctx, 'invalid_iso_instant');
      return undefined;
    }
    return parsed.value;
  });
}

export type ArrayOptions = {
  readonly minLength?: number;
  readonly maxLength?: number;
};

export function arraySchema<T>(item: Schema<T>, options: ArrayOptions = {}): Schema<T[]> {
  const inner = item as InternalSchema<T>;
  const { minLength, maxLength } = options;
  return schemaOf((input, ctx) => {
    if (!Array.isArray(input)) {
      issue(ctx, 'expected_array');
      return undefined;
    }
    if (minLength !== undefined && input.length < minLength) {
      issue(ctx, 'array_too_short');
    }
    if (maxLength !== undefined && input.length > maxLength) {
      issue(ctx, 'array_too_long');
    }
    const out: T[] = [];
    let allOk = true;
    const limit =
      maxLength !== undefined ? Math.min(input.length, maxLength) : input.length;
    for (let i = 0; i < limit; i += 1) {
      const child: ParseCtx = {
        path: childPath(ctx.path, i),
        depth: ctx.depth + 1,
        nodes: ctx.nodes,
        limits: ctx.limits,
        issues: ctx.issues,
      };
      if (!bumpNode(child) || !checkDepth(child)) {
        ctx.nodes = child.nodes;
        allOk = false;
        break;
      }
      const v = inner._parse(input[i], child);
      ctx.nodes = child.nodes;
      if (v === undefined) {
        allOk = false;
      } else {
        out.push(v);
      }
    }
    if (ctx.issues.length > 0 || !allOk) return undefined;
    if (minLength !== undefined && input.length < minLength) return undefined;
    if (maxLength !== undefined && input.length > maxLength) return undefined;
    return out;
  });
}

export type ObjectShape = Record<string, Schema<unknown>>;

type InferShape<S extends Record<string, Schema<unknown>>> = {
  [K in keyof S]: S[K] extends Schema<infer U> ? U : never;
};

type OptionalKeys<S extends Record<string, Schema<unknown>>> = {
  [K in keyof S]: S[K] extends Schema<infer U>
    ? undefined extends U
      ? K
      : never
    : never;
}[keyof S];

type RequiredKeys<S extends Record<string, Schema<unknown>>> = Exclude<
  keyof S,
  OptionalKeys<S>
>;

export type InferObject<S extends Record<string, Schema<unknown>>> = {
  [K in RequiredKeys<S>]: InferShape<S>[K];
} & {
  [K in OptionalKeys<S>]?: Exclude<InferShape<S>[K], undefined>;
};

/**
 * Object parser. Unknown keys are rejected by default.
 * Optional fields come from `optionalSchema(...)`.
 */
export function objectSchema<S extends Record<string, Schema<unknown>>>(
  shape: S,
): Schema<InferObject<S>> {
  const entries = Object.entries(shape) as [string, InternalSchema<unknown>][];
  return schemaOf((input, ctx) => {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      issue(ctx, 'expected_object');
      return undefined;
    }
    const obj = input as Record<string, unknown>;
    const keys = Object.keys(obj);
    for (const key of keys) {
      if (FORBIDDEN_KEYS.has(key)) {
        issue(ctx, 'forbidden_key', childPath(ctx.path, key));
      }
    }
    const known = new Set(entries.map(([k]) => k));
    for (const key of keys) {
      if (FORBIDDEN_KEYS.has(key)) continue;
      if (!known.has(key)) {
        issue(ctx, 'unexpected_field', childPath(ctx.path, key));
      }
    }

    const out: Record<string, unknown> = {};
    let allOk = true;
    for (const [key, fieldSchema] of entries) {
      const has = Object.prototype.hasOwnProperty.call(obj, key);
      const child: ParseCtx = {
        path: childPath(ctx.path, key),
        depth: ctx.depth + 1,
        nodes: ctx.nodes,
        limits: ctx.limits,
        issues: ctx.issues,
      };
      if (!has) {
        const before = ctx.issues.length;
        const v = fieldSchema._parse(undefined, child);
        ctx.nodes = child.nodes;
        if (ctx.issues.length > before) {
          allOk = false;
        } else if (v !== undefined) {
          out[key] = v;
        }
        continue;
      }
      if (!bumpNode(child) || !checkDepth(child)) {
        ctx.nodes = child.nodes;
        allOk = false;
        continue;
      }
      const v = fieldSchema._parse(obj[key], child);
      ctx.nodes = child.nodes;
      if (v === undefined) {
        allOk = false;
      } else {
        out[key] = v;
      }
    }

    if (ctx.issues.length > 0 || !allOk) return undefined;
    return out as InferObject<S>;
  });
}

/**
 * Wraps a schema so `undefined` (missing) is allowed and yields `undefined`.
 * `null` is still rejected by the inner schema unless it accepts null.
 */
export function optionalSchema<T>(inner: Schema<T>): Schema<T | undefined> {
  const field = inner as InternalSchema<T>;
  return schemaOf((input, ctx) => {
    if (input === undefined) return undefined;
    return field._parse(input, ctx);
  });
}

/** Convenience: parse with a schema (same as `schema.parse`). */
export function parseUnknown<T>(
  schema: Schema<T>,
  input: unknown,
  options?: ParseOptions,
): Result<T, ValidationError> {
  return schema.parse(input, options);
}
