import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { BlockManifest } from '../src/BlockContract.js';
import { resolveModuleLoadOrder } from '../src/load-order.js';

function m(
  id: string,
  deps: string[] = [],
  optionalDependencies?: string[],
): BlockManifest {
  return {
    id,
    name: id,
    dependencies: deps,
    permissions: [],
    entities: [],
    ...(optionalDependencies ? { optionalDependencies } : {}),
  };
}

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertOk(result: Result<string[], ValidationError>, expected: string[]): void {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok(${JSON.stringify(expected)}), got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
  expect(result.value).toEqual(expected);
}

function assertValidationError(
  result: Result<string[], ValidationError>,
  expected: { field?: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.reason}), got Ok: ${JSON.stringify(result.value)}`);
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.code).toBe('VALIDATION_ERROR');

  const { field, reason } = getFieldAndReason(result.error);
  if (expected.field !== undefined) {
    expect(field).toBe(expected.field);
  }
  expect(reason).toBe(expected.reason);

  if (result.error.details) {
    const keys = Object.keys(result.error.details).sort();
    expect(keys.every((k) => k === 'field' || k === 'reason')).toBe(true);
  }
}

describe('FND-CONTRACT-1 — resolveModuleLoadOrder', () => {
  it('returns ok([]) for an empty set', () => {
    assertOk(resolveModuleLoadOrder([]), []);
  });

  it('topologically orders hard dependencies (dependent after dependency)', () => {
    const staff = m('ru.krona.staff', ['ru.krona.core']);
    const core = m('ru.krona.core');
    assertOk(resolveModuleLoadOrder([staff, core]), ['ru.krona.core', 'ru.krona.staff']);
  });

  it('loads a chain in dependency order regardless of input order', () => {
    const a = m('ru.krona.a');
    const b = m('ru.krona.b', ['ru.krona.a']);
    const c = m('ru.krona.c', ['ru.krona.b']);
    assertOk(resolveModuleLoadOrder([c, a, b]), ['ru.krona.a', 'ru.krona.b', 'ru.krona.c']);
  });

  it('honours optionalDependencies only when the optional module is present', () => {
    const core = m('ru.krona.core');
    const staff = m('ru.krona.staff', ['ru.krona.core'], ['ru.krona.crm']);
    const crm = m('ru.krona.crm', ['ru.krona.core']);
    assertOk(resolveModuleLoadOrder([staff, crm, core]), [
      'ru.krona.core',
      'ru.krona.crm',
      'ru.krona.staff',
    ]);
  });

  it('ignores missing optionalDependencies (not an error)', () => {
    const core = m('ru.krona.core');
    const staff = m('ru.krona.staff', ['ru.krona.core'], ['ru.krona.crm']);
    assertOk(resolveModuleLoadOrder([staff, core]), ['ru.krona.core', 'ru.krona.staff']);
  });

  it('returns missing_dependency when a hard dependency is absent', () => {
    const staff = m('ru.krona.staff', ['ru.krona.core']);
    assertValidationError(resolveModuleLoadOrder([staff]), {
      field: 'dependencies',
      reason: 'missing_dependency',
    });
  });

  it('returns dependency_cycle for a cyclic hard dependency', () => {
    const a = m('ru.krona.a', ['ru.krona.b']);
    const b = m('ru.krona.b', ['ru.krona.a']);
    assertValidationError(resolveModuleLoadOrder([a, b]), {
      field: 'dependencies',
      reason: 'dependency_cycle',
    });
  });

  it('detects cycles introduced via present optionalDependencies', () => {
    const a = m('ru.krona.a', [], ['ru.krona.b']);
    const b = m('ru.krona.b', ['ru.krona.a']);
    assertValidationError(resolveModuleLoadOrder([a, b]), {
      field: 'dependencies',
      reason: 'dependency_cycle',
    });
  });

  it('returns duplicate_module_id when two manifests share an id', () => {
    const first = m('ru.krona.core');
    const second = m('ru.krona.core');
    assertValidationError(resolveModuleLoadOrder([first, second]), {
      field: 'id',
      reason: 'duplicate_module_id',
    });
  });

  it('is deterministic for independent modules (stable across calls)', () => {
    const x = m('ru.krona.x');
    const y = m('ru.krona.y');
    const z = m('ru.krona.z');
    const input = [z, x, y];
    const first = resolveModuleLoadOrder(input);
    const second = resolveModuleLoadOrder(input);
    expect(isOk(first)).toBe(true);
    expect(isOk(second)).toBe(true);
    if (isOk(first) && isOk(second)) {
      expect(first.value).toEqual(second.value);
      expect(first.value).toHaveLength(3);
      expect(new Set(first.value)).toEqual(new Set(['ru.krona.x', 'ru.krona.y', 'ru.krona.z']));
    }
  });

  it('keeps input order among modules with no relative edges', () => {
    const x = m('ru.krona.x');
    const y = m('ru.krona.y');
    const z = m('ru.krona.z');
    assertOk(resolveModuleLoadOrder([z, x, y]), ['ru.krona.z', 'ru.krona.x', 'ru.krona.y']);
  });

  it('never throws on invalid graphs — only Result', () => {
    expect(() => resolveModuleLoadOrder([m('ru.krona.a', ['missing'])])).not.toThrow();
    expect(() =>
      resolveModuleLoadOrder([m('ru.krona.a', ['ru.krona.b']), m('ru.krona.b', ['ru.krona.a'])]),
    ).not.toThrow();
    expect(() => resolveModuleLoadOrder([m('dup'), m('dup')])).not.toThrow();
  });
});
