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

describe('FND-CTR-6 — validateBlockManifest strict validation', () => {
  it('succeeds when all optional fields are omitted', () => {
    const minimal = validBase();
    assertOk(validateBlockManifest(minimal), minimal as BlockManifest);
  });

  describe('uiExtensions validation', () => {
    it('rejects uiExtensions when not an array with invalid_type', () => {
      const nonArrays = ['not-array', 123, true, {}, null];
      for (const val of nonArrays) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), uiExtensions: val }),
          { field: 'uiExtensions', reason: 'invalid_type' },
        );
      }
    });

    it('rejects uiExtensions when array contains non-object elements with invalid_ui_extension', () => {
      const badElements = [null, 'string', 123, true, []];
      for (const item of badElements) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), uiExtensions: [item] }),
          { field: 'uiExtensions', reason: 'invalid_ui_extension' },
        );
      }
    });

    it('rejects uiExtensions when element is missing or has invalid slot with invalid_ui_extension', () => {
      const badSlots = [
        {},
        { component: 'Comp' },
        { slot: 123, component: 'Comp' },
        { slot: null, component: 'Comp' },
        { slot: '', component: 'Comp' },
        { slot: '   ', component: 'Comp' },
        { slot: '\t\n', component: 'Comp' },
      ];
      for (const item of badSlots) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), uiExtensions: [item] }),
          { field: 'uiExtensions', reason: 'invalid_ui_extension' },
        );
      }
    });

    it('rejects uiExtensions when element is missing or has invalid component with invalid_ui_extension', () => {
      const badComponents = [
        { slot: 'header' },
        { slot: 'header', component: 123 },
        { slot: 'header', component: null },
        { slot: 'header', component: '' },
        { slot: 'header', component: '   ' },
        { slot: 'header', component: '\t\n' },
        { slot: 'header', component: {} },
      ];
      for (const item of badComponents) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), uiExtensions: [item] }),
          { field: 'uiExtensions', reason: 'invalid_ui_extension' },
        );
      }
    });

    it('rejects uiExtensions if any element in a multi-element array is invalid', () => {
      assertValidationError(
        validateBlockManifest({
          ...validBase(),
          uiExtensions: [
            { slot: 'header', component: 'HeaderWidget' },
            { slot: '', component: 'BadWidget' },
          ],
        }),
        { field: 'uiExtensions', reason: 'invalid_ui_extension' },
      );
    });

    it('accepts valid uiExtensions (empty array or valid objects)', () => {
      const empty = { ...validBase(), uiExtensions: [] };
      assertOk(validateBlockManifest(empty), empty as BlockManifest);

      const withExtensions = {
        ...validBase(),
        uiExtensions: [
          { slot: 'header', component: 'HeaderWidget' },
          { slot: 'sidebar.panel', component: 'SidebarPanel' },
        ],
      };
      assertOk(validateBlockManifest(withExtensions), withExtensions as BlockManifest);
    });
  });

  describe('promoteTargets validation', () => {
    it('rejects promoteTargets elements with target not matching PROMOTE_TARGET_RE', () => {
      const badTargets = [
        'invalid target with spaces',
        '123bad',
        'no_dot',
        '.leading.dot',
        'trailing.dot.',
        'has special!chars',
      ];
      for (const target of badTargets) {
        const res = validateBlockManifest({
          ...validBase(),
          promoteTargets: [{ target, label: 'Label', command: 'cmd' }],
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const { field, reason } = getFieldAndReason(res.error);
          expect(field).toBe('promoteTargets');
          expect(['invalid_promote_target', 'invalid_type']).toContain(reason);
        }
      }
    });
  });

  describe('routes validation', () => {
    it('rejects routes when not an array with invalid_type', () => {
      const nonArrays = ['string', 42, true, {}, null];
      for (const val of nonArrays) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), routes: val }),
          { field: 'routes', reason: 'invalid_type' },
        );
      }
    });

    it('rejects routes with non-string elements with invalid_type', () => {
      const badElements = [123, null, true, {}, []];
      for (const item of badElements) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), routes: [item] }),
          { field: 'routes', reason: 'invalid_type' },
        );
      }
    });

    it('accepts valid routes (empty array or non-empty strings)', () => {
      const empty = { ...validBase(), routes: [] };
      assertOk(validateBlockManifest(empty), empty as BlockManifest);

      const withRoutes = {
        ...validBase(),
        routes: ['/channels', '/channels/:id', '/settings'],
      };
      assertOk(validateBlockManifest(withRoutes), withRoutes as BlockManifest);
    });
  });

  describe('version validation', () => {
    it('rejects version when not a string with invalid_type', () => {
      const nonStrings = [123, true, {}, [], null];
      for (const val of nonStrings) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), version: val }),
          { field: 'version', reason: 'invalid_type' },
        );
      }
    });

    it('rejects empty and whitespace-only version', () => {
      for (const v of ['', '   ', '\t\n']) {
        const res = validateBlockManifest({ ...validBase(), version: v });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const { field, reason } = getFieldAndReason(res.error);
          expect(field).toBe('version');
          expect(['required', 'invalid_type']).toContain(reason);
        }
      }
    });

    it('accepts non-empty version string', () => {
      const input = { ...validBase(), version: '1.0.0' };
      assertOk(validateBlockManifest(input), input as BlockManifest);

      const inputPre = { ...validBase(), version: '0.1.0-alpha.1' };
      assertOk(validateBlockManifest(inputPre), inputPre as BlockManifest);
    });
  });

  describe('apiPrefix validation (5a)', () => {
    it('rejects apiPrefix when not a string with invalid_type', () => {
      const nonStrings = [42, true, {}, [], null];
      for (const val of nonStrings) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), apiPrefix: val }),
          { field: 'apiPrefix', reason: 'invalid_type' },
        );
      }
    });

    it('rejects empty and whitespace-only apiPrefix with invalid_type', () => {
      for (const val of ['', '   ', '\t\n']) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), apiPrefix: val }),
          { field: 'apiPrefix', reason: 'invalid_type' },
        );
      }
    });

    it('accepts non-empty apiPrefix string', () => {
      const input = { ...validBase(), apiPrefix: '/api/v1' };
      assertOk(validateBlockManifest(input), input as BlockManifest);

      const inputCustom = { ...validBase(), apiPrefix: '/custom/prefix' };
      assertOk(validateBlockManifest(inputCustom), inputCustom as BlockManifest);
    });
  });

  describe('rejection of empty and whitespace strings across all string arrays', () => {
    const stringArrayFields = [
      'dependencies',
      'permissions',
      'entities',
      'eventsEmitted',
      'eventsConsumed',
      'optionalDependencies',
      'configurableEntities',
      'routes',
    ] as const;

    for (const field of stringArrayFields) {
      it(`rejects empty string in ${field}`, () => {
        const input = {
          ...validBase(),
          // For configurableEntities, entities must contain valid elements if tested together
          entities: ['Channel', 'Thread'],
          [field]: [''],
        };
        const res = validateBlockManifest(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const info = getFieldAndReason(res.error);
          expect(info.field).toBe(field);
          expect(typeof info.reason).toBe('string');
          expect((info.reason as string).length).toBeGreaterThan(0);
        }
      });

      it(`rejects whitespace-only string in ${field}`, () => {
        const input = {
          ...validBase(),
          entities: ['Channel', 'Thread'],
          [field]: ['   '],
        };
        const res = validateBlockManifest(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const info = getFieldAndReason(res.error);
          expect(info.field).toBe(field);
          expect(typeof info.reason).toBe('string');
          expect((info.reason as string).length).toBeGreaterThan(0);
        }
      });

      it(`rejects whitespace element alongside valid elements in ${field}`, () => {
        const validItem = field === 'configurableEntities' ? 'Channel' : 'valid.item';
        const input = {
          ...validBase(),
          entities: ['Channel', 'Thread'],
          [field]: [validItem, '   '],
        };
        const res = validateBlockManifest(input);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const info = getFieldAndReason(res.error);
          expect(info.field).toBe(field);
          expect(typeof info.reason).toBe('string');
          expect((info.reason as string).length).toBeGreaterThan(0);
        }
      });
    }
  });

  describe('configurableEntities subset validation', () => {
    it('rejects configurableEntities containing entities not in entities', () => {
      const res = validateBlockManifest({
        ...validBase(),
        entities: ['Channel', 'Thread'],
        configurableEntities: ['Channel', 'UnknownEntity'],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const { field, reason } = getFieldAndReason(res.error);
        expect(field).toBe('configurableEntities');
        expect(['unknown_entity', 'unknown_configurable_entity']).toContain(reason);
      }
    });

    it('accepts configurableEntities when it is a valid subset of entities', () => {
      const input = {
        ...validBase(),
        entities: ['Channel', 'Thread', 'Message'],
        configurableEntities: ['Channel', 'Message'],
      };
      assertOk(validateBlockManifest(input), input as BlockManifest);

      const emptyConfig = {
        ...validBase(),
        entities: ['Channel'],
        configurableEntities: [],
      };
      assertOk(validateBlockManifest(emptyConfig), emptyConfig as BlockManifest);
    });
  });

  describe('full manifest and error details security', () => {
    it('returns ok for a full manifest with all optional fields valid', () => {
      const fullInput = {
        ...validBase(),
        version: '1.2.3',
        apiPrefix: '/api/v1',
        optionalDependencies: ['ru.krona.auth'],
        configurableEntities: ['Channel'],
        eventsEmitted: ['channel.created'],
        eventsConsumed: ['user.registered'],
        routes: ['/channels', '/channels/:id'],
        uiExtensions: [
          { slot: 'header.action', component: 'CreateChannelButton' },
          { slot: 'sidebar.nav', component: 'ChannelNavItem' },
        ],
        promoteTargets: [
          { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
        ],
      };
      assertOk(validateBlockManifest(fullInput), fullInput as BlockManifest);
    });

    it('does not reflect raw values for new fields into error details', () => {
      const evilPayload = '<script>alert("xss")</script>';
      const testCases: Record<string, unknown>[] = [
        { ...validBase(), uiExtensions: [{ slot: evilPayload, component: 123 }] },
        { ...validBase(), version: { evil: evilPayload } },
        { ...validBase(), apiPrefix: { evil: evilPayload } },
        { ...validBase(), routes: [evilPayload, '   '] },
        { ...validBase(), dependencies: ['ru.krona.core', evilPayload + '   '] },
      ];

      for (const tc of testCases) {
        const res = validateBlockManifest(tc);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const details = res.error.details ?? {};
          expect(JSON.stringify(details)).not.toContain('alert');
          expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
        }
      }
    });
  });
});

describe('FND-CTR-8 — trim consistency: reject leading/trailing whitespace in scalar and nested strings', () => {
  describe('version leading/trailing whitespace rejection', () => {
    it('rejects version with leading or trailing whitespace with invalid_type', () => {
      const whitespaceVersions = [
        '  1.0.0  ',
        ' 1.0.0',
        '1.0.0 ',
        '\t1.0.0',
        '1.0.0\n',
        '\r\n1.0.0\r\n',
      ];
      for (const v of whitespaceVersions) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), version: v }),
          { field: 'version', reason: 'invalid_type' },
        );
      }
    });

    it('accepts valid version without leading/trailing whitespace', () => {
      const validVersions = ['1.0.0', '0.1.0-alpha.1', '2.0.0-rc.3+build.123'];
      for (const v of validVersions) {
        const input = { ...validBase(), version: v };
        assertOk(validateBlockManifest(input), input as BlockManifest);
      }
    });
  });

  describe('apiPrefix leading/trailing whitespace rejection', () => {
    it('rejects apiPrefix with leading or trailing whitespace with invalid_type', () => {
      const whitespacePrefixes = [
        '  /api/v1  ',
        ' /api/v1',
        '/api/v1 ',
        '\t/api/v1',
        '/api/v1\n',
        '\r\n/api/v1\r\n',
      ];
      for (const prefix of whitespacePrefixes) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), apiPrefix: prefix }),
          { field: 'apiPrefix', reason: 'invalid_type' },
        );
      }
    });

    it('accepts valid apiPrefix without leading/trailing whitespace', () => {
      const validPrefixes = ['/api/v1', '/custom/prefix', '/a'];
      for (const prefix of validPrefixes) {
        const input = { ...validBase(), apiPrefix: prefix };
        assertOk(validateBlockManifest(input), input as BlockManifest);
      }
    });
  });

  describe('uiExtensions slot and component leading/trailing whitespace rejection', () => {
    it('rejects uiExtensions element with slot having leading or trailing whitespace with invalid_ui_extension', () => {
      const badSlots = [
        '  header  ',
        ' header',
        'header ',
        '\theader',
        'header\n',
      ];
      for (const slot of badSlots) {
        assertValidationError(
          validateBlockManifest({
            ...validBase(),
            uiExtensions: [{ slot, component: 'HeaderWidget' }],
          }),
          { field: 'uiExtensions', reason: 'invalid_ui_extension' },
        );
      }
    });

    it('rejects uiExtensions element with component having leading or trailing whitespace with invalid_ui_extension', () => {
      const badComponents = [
        '  HeaderWidget  ',
        ' HeaderWidget',
        'HeaderWidget ',
        '\tHeaderWidget',
        'HeaderWidget\n',
      ];
      for (const component of badComponents) {
        assertValidationError(
          validateBlockManifest({
            ...validBase(),
            uiExtensions: [{ slot: 'header', component }],
          }),
          { field: 'uiExtensions', reason: 'invalid_ui_extension' },
        );
      }
    });

    it('accepts valid uiExtensions without leading/trailing whitespace', () => {
      const validExtensions = [
        { slot: 'header', component: 'HeaderWidget' },
        { slot: 'sidebar.panel', component: 'Sidebar Panel Component' },
      ];
      const input = {
        ...validBase(),
        uiExtensions: validExtensions,
      };
      assertOk(validateBlockManifest(input), input as BlockManifest);
    });
  });

  describe('promoteTargets strings leading/trailing whitespace rejection', () => {
    it('rejects promoteTargets element with label having leading or trailing whitespace with invalid_type', () => {
      const badLabels = [
        '  В сделку  ',
        ' В сделку',
        'В сделку ',
        '\tВ сделку',
        'В сделку\n',
      ];
      for (const label of badLabels) {
        assertValidationError(
          validateBlockManifest({
            ...validBase(),
            promoteTargets: [{ target: 'crm.Deal', label, command: 'crm.createDeal' }],
          }),
          { field: 'promoteTargets', reason: 'invalid_type' },
        );
      }
    });

    it('rejects promoteTargets element with command having leading or trailing whitespace with invalid_type', () => {
      const badCommands = [
        '  crm.createDeal  ',
        ' crm.createDeal',
        'crm.createDeal ',
        '\tcrm.createDeal',
        'crm.createDeal\n',
      ];
      for (const command of badCommands) {
        assertValidationError(
          validateBlockManifest({
            ...validBase(),
            promoteTargets: [{ target: 'crm.Deal', label: 'В сделку', command }],
          }),
          { field: 'promoteTargets', reason: 'invalid_type' },
        );
      }
    });

    it('rejects promoteTargets element with target having leading or trailing whitespace', () => {
      const badTargets = [
        '  crm.Deal  ',
        ' crm.Deal',
        'crm.Deal ',
      ];
      for (const target of badTargets) {
        const res = validateBlockManifest({
          ...validBase(),
          promoteTargets: [{ target, label: 'В сделку', command: 'crm.createDeal' }],
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const { field, reason } = getFieldAndReason(res.error);
          expect(field).toBe('promoteTargets');
          expect(['invalid_type', 'invalid_promote_target']).toContain(reason);
        }
      }
    });

    it('accepts valid promoteTargets without leading/trailing whitespace', () => {
      const input = {
        ...validBase(),
        promoteTargets: [
          { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
          { target: 'helpdesk.Ticket', label: 'Создать заявку', command: 'helpdesk.createTicket' },
        ],
      };
      assertOk(validateBlockManifest(input), input as BlockManifest);
    });
  });

  describe('security and error shape for untrimmed scalar/nested inputs', () => {
    it('does not reflect untrimmed strings into error details', () => {
      const untrimmedPayload = '  <script>evil()</script>  ';
      const testCases: Record<string, unknown>[] = [
        { ...validBase(), version: untrimmedPayload },
        { ...validBase(), apiPrefix: untrimmedPayload },
        { ...validBase(), uiExtensions: [{ slot: untrimmedPayload, component: 'Comp' }] },
        { ...validBase(), uiExtensions: [{ slot: 'header', component: untrimmedPayload }] },
        {
          ...validBase(),
          promoteTargets: [{ target: 'crm.Deal', label: untrimmedPayload, command: 'cmd' }],
        },
        {
          ...validBase(),
          promoteTargets: [{ target: 'crm.Deal', label: 'Label', command: untrimmedPayload }],
        },
      ];

      for (const tc of testCases) {
        const res = validateBlockManifest(tc);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const details = res.error.details ?? {};
          expect(JSON.stringify(details)).not.toContain('evil');
          expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
        }
      }
    });
  });
});

describe('FND-CTR-11 — settingsSchema validation', () => {
  describe('absence or undefined settingsSchema', () => {
    it('accepts manifest when settingsSchema is omitted', () => {
      const input = validBase();
      delete input.settingsSchema;
      assertOk(validateBlockManifest(input), input as BlockManifest);
    });

    it('accepts manifest when settingsSchema is undefined', () => {
      const input = { ...validBase(), settingsSchema: undefined };
      assertOk(validateBlockManifest(input), input as BlockManifest);
    });
  });

  describe('valid settingsSchema', () => {
    it('accepts valid relative path strings ending in .json', () => {
      const validPaths = [
        'settings.json',
        'config/settings.json',
        'schemas/module-settings.v1.json',
        'a/b/c/d.json',
      ];
      for (const path of validPaths) {
        const input = { ...validBase(), settingsSchema: path };
        assertOk(validateBlockManifest(input), input as BlockManifest);
      }
    });

    it('accepts valid object schemas with groups array', () => {
      const validObjects = [
        { groups: [] },
        { groups: [{ id: 'general', title: 'General Settings' }] },
        { groups: ['anything'], otherField: 123 },
      ];
      for (const schema of validObjects) {
        const input = { ...validBase(), settingsSchema: schema };
        assertOk(validateBlockManifest(input), input as BlockManifest);
      }
    });
  });

  describe('rejects invalid path strings with invalid_path', () => {
    it('rejects path traversal attempts', () => {
      const traversalPaths = [
        '../../etc/passwd',
        'schema/../../../secret.json',
        '../settings.json',
        'config/../settings.json',
        'config/..',
        '..',
      ];
      for (const path of traversalPaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });

    it('rejects absolute paths', () => {
      const absolutePaths = [
        '/etc/passwd',
        '/settings.json',
        '/var/data/schema.json',
      ];
      for (const path of absolutePaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });

    it('rejects paths not ending in .json', () => {
      const nonJsonPaths = [
        'settings.yaml',
        'settings.js',
        'settings.json.bak',
        'settings',
        'schema.JSON',
      ];
      for (const path of nonJsonPaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });

    it('rejects paths starting with ./ or containing consecutive slashes //', () => {
      const badSlashPaths = [
        './settings.json',
        'a//b.json',
        'schema///test.json',
      ];
      for (const path of badSlashPaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });

    it('rejects empty, whitespace-only, or leading/trailing whitespace paths', () => {
      const badWhitespacePaths = [
        '',
        '   ',
        '\t\n',
        ' settings.json',
        'settings.json ',
        ' config/settings.json ',
        '\tsettings.json',
      ];
      for (const path of badWhitespacePaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });

    it('rejects paths with characters outside [a-zA-Z0-9_\\-./]', () => {
      const badCharPaths = [
        'settings schema.json',
        'settings\\schema.json',
        'settings:schema.json',
        'settings@schema.json',
        'settings?schema.json',
        'settings#schema.json',
      ];
      for (const path of badCharPaths) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: path }),
          { field: 'settingsSchema', reason: 'invalid_path' },
        );
      }
    });
  });

  describe('rejects invalid types and non-object schemas with invalid_type', () => {
    it('rejects primitives and arrays as invalid_type', () => {
      const invalidValues = [
        42,
        0,
        -1,
        [],
        ['settings.json'],
        null,
        true,
        false,
      ];
      for (const val of invalidValues) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: val }),
          { field: 'settingsSchema', reason: 'invalid_type' },
        );
      }
    });

    it('rejects objects missing groups or with non-array groups as invalid_type', () => {
      const badObjects = [
        {},
        { notGroups: [] },
        { groups: null },
        { groups: 'invalid' },
        { groups: 123 },
        { groups: {} },
        { groups: true },
      ];
      for (const obj of badObjects) {
        assertValidationError(
          validateBlockManifest({ ...validBase(), settingsSchema: obj }),
          { field: 'settingsSchema', reason: 'invalid_type' },
        );
      }
    });
  });

  describe('security and error detail shape', () => {
    it('does not leak untrusted path or raw object into error details', () => {
      const evilPath = '../../../../etc/passwd';
      const res = validateBlockManifest({ ...validBase(), settingsSchema: evilPath });
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const details = res.error.details ?? {};
        expect(JSON.stringify(details)).not.toContain('passwd');
        expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
        expect(details.field).toBe('settingsSchema');
        expect(details.reason).toBe('invalid_path');
      }

      const evilObj = { groups: 'evil<script>' };
      const resObj = validateBlockManifest({ ...validBase(), settingsSchema: evilObj });
      expect(isErr(resObj)).toBe(true);
      if (isErr(resObj)) {
        const details = resObj.error.details ?? {};
        expect(JSON.stringify(details)).not.toContain('script');
        expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
        expect(details.field).toBe('settingsSchema');
        expect(details.reason).toBe('invalid_type');
      }
    });
  });
});



