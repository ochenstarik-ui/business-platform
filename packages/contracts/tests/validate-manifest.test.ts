import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { BlockManifest } from '../src/BlockContract.js';
import { validateBlockManifest } from '../src/validate-manifest.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertOk(result: Result<BlockManifest, ValidationError>, expected: BlockManifest): void {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
  expect(result.value).toEqual(expected);
}

function assertValidationError(
  result: Result<BlockManifest, ValidationError>,
  expected: { field: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.reason}), got Ok`);
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.code).toBe('VALIDATION_ERROR');

  const { field, reason } = getFieldAndReason(result.error);
  expect(field).toBe(expected.field);
  expect(reason).toBe(expected.reason);

  if (result.error.details) {
    const keys = Object.keys(result.error.details).sort();
    expect(keys.every((k) => k === 'field' || k === 'reason')).toBe(true);
  }
}

const validBase = (): Record<string, unknown> => ({
  id: 'ru.krona.communication',
  name: 'Коммуникация',
  dependencies: ['ru.krona.core'],
  permissions: ['communication:read'],
  entities: ['Channel', 'Thread', 'Message'],
});

describe('FND-CONTRACT-2 — validateBlockManifest', () => {
  it('rejects null and non-objects as invalid_type on manifest', () => {
    assertValidationError(validateBlockManifest(null), {
      field: 'manifest',
      reason: 'invalid_type',
    });
    assertValidationError(validateBlockManifest(42), {
      field: 'manifest',
      reason: 'invalid_type',
    });
    assertValidationError(validateBlockManifest('x'), {
      field: 'manifest',
      reason: 'invalid_type',
    });
    assertValidationError(validateBlockManifest([]), {
      field: 'manifest',
      reason: 'invalid_type',
    });
  });

  it('requires non-empty id and name; missing → required, wrong type → invalid_type', () => {
    const missingId = validBase();
    delete missingId.id;
    assertValidationError(validateBlockManifest(missingId), {
      field: 'id',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), id: '' }), {
      field: 'id',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), id: 1 }), {
      field: 'id',
      reason: 'invalid_type',
    });

    const missingName = validBase();
    delete missingName.name;
    assertValidationError(validateBlockManifest(missingName), {
      field: 'name',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), name: '   ' }), {
      field: 'name',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), name: true }), {
      field: 'name',
      reason: 'invalid_type',
    });
  });

  it('requires string arrays for dependencies, permissions, entities', () => {
    const noDeps = validBase();
    delete noDeps.dependencies;
    assertValidationError(validateBlockManifest(noDeps), {
      field: 'dependencies',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), dependencies: 'x' }), {
      field: 'dependencies',
      reason: 'invalid_type',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), dependencies: [1] }), {
      field: 'dependencies',
      reason: 'invalid_type',
    });

    const noPerms = validBase();
    delete noPerms.permissions;
    assertValidationError(validateBlockManifest(noPerms), {
      field: 'permissions',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), permissions: null }), {
      field: 'permissions',
      reason: 'invalid_type',
    });

    const noEntities = validBase();
    delete noEntities.entities;
    assertValidationError(validateBlockManifest(noEntities), {
      field: 'entities',
      reason: 'required',
    });

    assertValidationError(validateBlockManifest({ ...validBase(), entities: ['ok', 2] }), {
      field: 'entities',
      reason: 'invalid_type',
    });
  });

  it('accepts empty arrays for required string-array fields', () => {
    const input = {
      id: 'ru.krona.core',
      name: 'Core',
      dependencies: [] as string[],
      permissions: [] as string[],
      entities: [] as string[],
    };
    assertOk(validateBlockManifest(input), input as BlockManifest);
  });

  it('rejects id that is not reverse-DNS ru.krona.* with ≥3 segments', () => {
    assertValidationError(validateBlockManifest({ ...validBase(), id: 'ru.krona' }), {
      field: 'id',
      reason: 'invalid_id',
    });
    assertValidationError(validateBlockManifest({ ...validBase(), id: 'Ru.Krona.Core' }), {
      field: 'id',
      reason: 'invalid_id',
    });
    assertValidationError(validateBlockManifest({ ...validBase(), id: 'com.example.app' }), {
      field: 'id',
      reason: 'invalid_id',
    });
    assertValidationError(validateBlockManifest({ ...validBase(), id: 'ru.krona.bad_id' }), {
      field: 'id',
      reason: 'invalid_id',
    });
  });

  it('validates optional string arrays when present', () => {
    assertValidationError(
      validateBlockManifest({ ...validBase(), optionalDependencies: 'nope' }),
      { field: 'optionalDependencies', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({ ...validBase(), optionalDependencies: [1] }),
      { field: 'optionalDependencies', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({ ...validBase(), eventsEmitted: [null] }),
      { field: 'eventsEmitted', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({ ...validBase(), eventsConsumed: {} }),
      { field: 'eventsConsumed', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({ ...validBase(), configurableEntities: [42] }),
      { field: 'configurableEntities', reason: 'invalid_type' },
    );
  });

  it('validates promoteTargets shape, target format, and duplicates', () => {
    assertValidationError(
      validateBlockManifest({ ...validBase(), promoteTargets: 'x' }),
      { field: 'promoteTargets', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({
        ...validBase(),
        promoteTargets: [{ target: '', label: 'L', command: 'c' }],
      }),
      { field: 'promoteTargets', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({
        ...validBase(),
        promoteTargets: [{ target: 'crm.Deal', label: 1, command: 'c' }],
      }),
      { field: 'promoteTargets', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({
        ...validBase(),
        promoteTargets: [{ target: 'Deal', label: 'L', command: 'c' }],
      }),
      { field: 'promoteTargets', reason: 'invalid_type' },
    );
    assertValidationError(
      validateBlockManifest({
        ...validBase(),
        promoteTargets: [
          { target: 'crm.Deal', label: 'A', command: 'a' },
          { target: 'crm.Deal', label: 'B', command: 'b' },
        ],
      }),
      { field: 'promoteTargets', reason: 'duplicate_promote_target' },
    );
  });

  it('rejects configurableEntities not listed in entities', () => {
    assertValidationError(
      validateBlockManifest({
        ...validBase(),
        configurableEntities: ['Thread', 'Unknown'],
      }),
      { field: 'configurableEntities', reason: 'unknown_configurable_entity' },
    );
  });

  it('returns ok(manifest) for a full valid manifest', () => {
    const input = {
      ...validBase(),
      optionalDependencies: ['ru.krona.crm'],
      configurableEntities: ['Thread', 'Message'],
      eventsEmitted: ['message.created'],
      eventsConsumed: ['contact.updated'],
      promoteTargets: [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
        { target: 'helpdesk.Ticket', label: 'В заявку', command: 'helpdesk.createTicket' },
      ],
    };
    assertOk(validateBlockManifest(input), input as BlockManifest);
  });

  it('returns the first error only (id before later fields)', () => {
    assertValidationError(
      validateBlockManifest({
        id: 'bad',
        name: '',
        dependencies: null,
        permissions: null,
        entities: null,
      }),
      { field: 'id', reason: 'invalid_id' },
    );
  });

  it('is prototype-safe: inherited keys are ignored as missing', () => {
    const proto = { id: 'ru.krona.fromproto', name: 'X' };
    const input = Object.create(proto) as Record<string, unknown>;
    input.dependencies = [];
    input.permissions = [];
    input.entities = [];
    assertValidationError(validateBlockManifest(input), {
      field: 'id',
      reason: 'required',
    });
  });

  it('does not reflect raw input into error details', () => {
    const result = validateBlockManifest({ ...validBase(), id: { evil: true } });
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) return;
    const details = result.error.details ?? {};
    expect(JSON.stringify(details)).not.toContain('evil');
    expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
  });
});
