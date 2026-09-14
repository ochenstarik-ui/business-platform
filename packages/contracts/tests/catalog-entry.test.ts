import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { ModuleCatalogEntry } from '../src/catalog-entry.js';
import { buildModuleCatalogEntry } from '../src/catalog-entry.js';
import { buildModuleCatalogEntry as buildModuleCatalogEntryFromIndex } from '../src/index.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertValidationError(
  result: Result<ModuleCatalogEntry, ValidationError>,
  expected: { field: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(
      `Expected Err(${expected.field}:${expected.reason}), got Ok: ${JSON.stringify(
        (result as { value: unknown }).value,
      )}`,
    );
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.code).toBe('VALIDATION_ERROR');

  const { field, reason } = getFieldAndReason(result.error);
  expect(field).toBe(expected.field);
  expect(reason).toBe(expected.reason);

  if (result.error.details) {
    const keys = Object.keys(result.error.details).sort();
    expect(keys).toEqual(['field', 'reason']);
  }
}

function assertOk(
  result: Result<ModuleCatalogEntry, ValidationError>,
  expected: ModuleCatalogEntry,
): void {
  expect(isErr(result)).toBe(false);
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
  expect(result.value).toEqual(expected);
}

function createValidManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.communication',
    name: 'Коммуникация',
    version: '1.2.3',
    dependencies: ['ru.krona.core'],
    permissions: ['communication:read', 'communication:write'],
    entities: ['Channel', 'Thread', 'Message'],
    eventsEmitted: ['communication.message_sent'],
    eventsConsumed: ['user.registered'],
    uiExtensions: [
      { slot: 'header.actions', component: 'ChatWidget' },
      { slot: 'sidebar.main', component: 'ChannelList' },
    ],
    settingsSchema: {
      groups: [{ id: 'general' }],
    },
    ...overrides,
  };
}

describe('FND-CTR-13 — buildModuleCatalogEntry', () => {
  describe('exports', () => {
    it('is exported from direct module and from index.ts', () => {
      expect(typeof buildModuleCatalogEntry).toBe('function');
      expect(typeof buildModuleCatalogEntryFromIndex).toBe('function');
      expect(buildModuleCatalogEntry).toBe(buildModuleCatalogEntryFromIndex);
    });
  });

  describe('manifest validation failures', () => {
    it('rejects non-object values as invalid_manifest on field manifest', () => {
      const invalidInputs = [
        null,
        undefined,
        42,
        'string',
        true,
        false,
        Symbol('invalid'),
        [],
        () => {},
      ];

      for (const input of invalidInputs) {
        const result = buildModuleCatalogEntry(input);
        assertValidationError(result, {
          field: 'manifest',
          reason: 'invalid_manifest',
        });
      }
    });

    it('rejects manifest missing required fields (id, name, dependencies, permissions, entities)', () => {
      const requiredFields = ['id', 'name', 'dependencies', 'permissions', 'entities'];

      for (const field of requiredFields) {
        const manifest = createValidManifest();
        delete manifest[field];
        const result = buildModuleCatalogEntry(manifest);
        assertValidationError(result, {
          field: 'manifest',
          reason: 'invalid_manifest',
        });
      }
    });

    it('rejects manifest with invalid field formats (e.g. invalid id, empty name, bad arrays, invalid settingsSchema)', () => {
      const badManifests = [
        createValidManifest({ id: 'invalid-id' }),
        createValidManifest({ id: 'com.example.service' }),
        createValidManifest({ id: '' }),
        createValidManifest({ name: '' }),
        createValidManifest({ name: '   ' }),
        createValidManifest({ dependencies: 'not-an-array' }),
        createValidManifest({ dependencies: [123] }),
        createValidManifest({ permissions: 'bad' }),
        createValidManifest({ entities: false }),
        createValidManifest({ optionalDependencies: 'not-array' }),
        createValidManifest({ eventsEmitted: 'not-array' }),
        createValidManifest({ eventsConsumed: 'not-array' }),
        createValidManifest({ uiExtensions: 'not-array' }),
        createValidManifest({ uiExtensions: [{ slot: '', component: '' }] }),
        createValidManifest({ settingsSchema: 123 }),
        createValidManifest({ settingsSchema: '' }),
        createValidManifest({ settingsSchema: '/outside/path' }),
        createValidManifest({ settingsSchema: '../relative/escape' }),
        createValidManifest({ settingsSchema: {} }), // missing groups
        createValidManifest({ settingsSchema: { groups: 'invalid' } }),
      ];

      for (const bad of badManifests) {
        const result = buildModuleCatalogEntry(bad);
        assertValidationError(result, {
          field: 'manifest',
          reason: 'invalid_manifest',
        });
      }
    });

    it('sanitizes error details: contains only field and reason without reflecting manifest contents', () => {
      const evilManifest = {
        id: 'bad',
        secretToken: 'super-secret-token-12345',
        entities: ['SecretCardNumber'],
      };
      const result = buildModuleCatalogEntry(evilManifest);
      assertValidationError(result, {
        field: 'manifest',
        reason: 'invalid_manifest',
      });

      if (isErr(result) && result.error.details) {
        expect(Object.keys(result.error.details).sort()).toEqual(['field', 'reason']);
        expect(JSON.stringify(result.error.details)).not.toContain('super-secret-token-12345');
        expect(JSON.stringify(result.error.details)).not.toContain('SecretCardNumber');
      }
    });
  });

  describe('valid catalog entry projection', () => {
    it('correctly projects full valid manifest', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.crm',
        name: 'CRM Модуль',
        version: '2.0.1',
        dependencies: ['ru.krona.core', 'ru.krona.auth'],
        optionalDependencies: ['ru.krona.analytics'],
        permissions: ['crm:read', 'crm:write', 'crm:admin'],
        entities: ['Deal', 'Contact', 'Company', 'Lead'],
        eventsEmitted: ['deal.created', 'deal.closed'],
        eventsConsumed: ['user.created'],
        uiExtensions: [
          { slot: 'sidebar.menu', component: 'CrmNav' },
          { slot: 'header.status', component: 'CrmStatus' },
        ],
        settingsSchema: { groups: [{ id: 'general' }] },
      });

      const result = buildModuleCatalogEntry(manifest);
      assertOk(result, {
        moduleId: 'ru.krona.crm',
        name: 'CRM Модуль',
        version: '2.0.1',
        requestedPermissions: ['crm:admin', 'crm:read', 'crm:write'],
        entityCount: 4,
        emittedEventCount: 2,
        consumedEventCount: 1,
        uiSlotCount: 2,
        configurable: true,
        requiredModuleIds: ['ru.krona.auth', 'ru.krona.core'],
      });
    });

    it('handles minimal manifest without optional fields with zero counters and empty lists', () => {
      const minimalManifest = {
        id: 'ru.krona.minimal',
        name: 'Минимальный Модуль',
        dependencies: [],
        permissions: [],
        entities: [],
      };

      const result = buildModuleCatalogEntry(minimalManifest);
      assertOk(result, {
        moduleId: 'ru.krona.minimal',
        name: 'Минимальный Модуль',
        version: '',
        requestedPermissions: [],
        entityCount: 0,
        emittedEventCount: 0,
        consumedEventCount: 0,
        uiSlotCount: 0,
        configurable: false,
        requiredModuleIds: [],
      });
    });

    it('sets version to empty string when version is missing or undefined', () => {
      const noVersion = createValidManifest();
      delete noVersion.version;
      const res1 = buildModuleCatalogEntry(noVersion);
      expect(isOk(res1)).toBe(true);
      if (isOk(res1)) {
        expect(res1.value.version).toBe('');
      }

      const undefVersion = createValidManifest({ version: undefined });
      const res2 = buildModuleCatalogEntry(undefVersion);
      expect(isOk(res2)).toBe(true);
      if (isOk(res2)) {
        expect(res2.value.version).toBe('');
      }
    });

    it('preserves version as declared when present', () => {
      const manifest = createValidManifest({ version: '3.4.5-beta.1' });
      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.version).toBe('3.4.5-beta.1');
      }
    });
  });

  describe('permissions handling', () => {
    it('collapses duplicates in requestedPermissions', () => {
      const manifest = createValidManifest({
        permissions: ['perm:read', 'perm:write', 'perm:read', 'perm:write', 'perm:read'],
      });

      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.requestedPermissions).toEqual(['perm:read', 'perm:write']);
      }
    });

    it('sorts requestedPermissions ascending using </>, strictly independent of input order and without localeCompare', () => {
      const permissionsUnsorted = ['z:perm', 'a:perm', 'M:perm', 'b:perm', 'A:perm'];
      const expectedAsciiOrder = ['A:perm', 'M:perm', 'a:perm', 'b:perm', 'z:perm'];

      const manifest1 = createValidManifest({ permissions: permissionsUnsorted });
      const manifest2 = createValidManifest({ permissions: [...permissionsUnsorted].reverse() });

      const res1 = buildModuleCatalogEntry(manifest1);
      const res2 = buildModuleCatalogEntry(manifest2);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value.requestedPermissions).toEqual(expectedAsciiOrder);
        expect(res2.value.requestedPermissions).toEqual(expectedAsciiOrder);
      }
    });
  });

  describe('requiredModuleIds handling', () => {
    it('takes requiredModuleIds strictly from dependencies, excluding optionalDependencies', () => {
      const manifest = createValidManifest({
        dependencies: ['ru.krona.core', 'ru.krona.billing'],
        optionalDependencies: ['ru.krona.analytics', 'ru.krona.monitoring'],
      });

      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.requiredModuleIds).toEqual(['ru.krona.billing', 'ru.krona.core']);
        expect(res.value.requiredModuleIds).not.toContain('ru.krona.analytics');
        expect(res.value.requiredModuleIds).not.toContain('ru.krona.monitoring');
      }
    });

    it('sorts requiredModuleIds ascending via </> independent of input order and collapses duplicates', () => {
      const deps = ['ru.krona.zebra', 'ru.krona.alpha', 'ru.krona.beta', 'ru.krona.alpha'];
      const expectedOrder = ['ru.krona.alpha', 'ru.krona.beta', 'ru.krona.zebra'];

      const manifest1 = createValidManifest({ dependencies: deps });
      const manifest2 = createValidManifest({ dependencies: [...deps].reverse() });

      const res1 = buildModuleCatalogEntry(manifest1);
      const res2 = buildModuleCatalogEntry(manifest2);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value.requiredModuleIds).toEqual(expectedOrder);
        expect(res2.value.requiredModuleIds).toEqual(expectedOrder);
      }
    });
  });

  describe('counters', () => {
    it('counts entityCount from entities', () => {
      const manifest0 = createValidManifest({ entities: [] });
      const manifest3 = createValidManifest({ entities: ['Account', 'Invoice', 'Payment'] });

      const res0 = buildModuleCatalogEntry(manifest0);
      const res3 = buildModuleCatalogEntry(manifest3);

      expect(isOk(res0)).toBe(true);
      expect(isOk(res3)).toBe(true);
      if (isOk(res0) && isOk(res3)) {
        expect(res0.value.entityCount).toBe(0);
        expect(res3.value.entityCount).toBe(3);
      }
    });

    it('counts emittedEventCount from eventsEmitted (0 when omitted)', () => {
      const manifestOmitted = createValidManifest();
      delete manifestOmitted.eventsEmitted;
      const manifestPresent = createValidManifest({
        eventsEmitted: ['ev.one', 'ev.two', 'ev.three'],
      });

      const resOmitted = buildModuleCatalogEntry(manifestOmitted);
      const resPresent = buildModuleCatalogEntry(manifestPresent);

      expect(isOk(resOmitted)).toBe(true);
      expect(isOk(resPresent)).toBe(true);
      if (isOk(resOmitted) && isOk(resPresent)) {
        expect(resOmitted.value.emittedEventCount).toBe(0);
        expect(resPresent.value.emittedEventCount).toBe(3);
      }
    });

    it('counts consumedEventCount from eventsConsumed (0 when omitted)', () => {
      const manifestOmitted = createValidManifest();
      delete manifestOmitted.eventsConsumed;
      const manifestPresent = createValidManifest({
        eventsConsumed: ['ev.in1', 'ev.in2'],
      });

      const resOmitted = buildModuleCatalogEntry(manifestOmitted);
      const resPresent = buildModuleCatalogEntry(manifestPresent);

      expect(isOk(resOmitted)).toBe(true);
      expect(isOk(resPresent)).toBe(true);
      if (isOk(resOmitted) && isOk(resPresent)) {
        expect(resOmitted.value.consumedEventCount).toBe(0);
        expect(resPresent.value.consumedEventCount).toBe(2);
      }
    });

    it('counts uiSlotCount by distinct slots in uiExtensions (two components in same slot = 1 point of extension)', () => {
      const manifestSingleSlot = createValidManifest({
        uiExtensions: [
          { slot: 'dashboard.widget', component: 'WidgetA' },
          { slot: 'dashboard.widget', component: 'WidgetB' },
        ],
      });

      const resSingle = buildModuleCatalogEntry(manifestSingleSlot);
      expect(isOk(resSingle)).toBe(true);
      if (isOk(resSingle)) {
        expect(resSingle.value.uiSlotCount).toBe(1);
      }

      const manifestMultiSlot = createValidManifest({
        uiExtensions: [
          { slot: 'header.actions', component: 'Btn1' },
          { slot: 'header.actions', component: 'Btn2' },
          { slot: 'sidebar.footer', component: 'Btn3' },
        ],
      });

      const resMulti = buildModuleCatalogEntry(manifestMultiSlot);
      expect(isOk(resMulti)).toBe(true);
      if (isOk(resMulti)) {
        expect(resMulti.value.uiSlotCount).toBe(2);
      }

      const manifestEmpty = createValidManifest({ uiExtensions: [] });
      const manifestOmitted = createValidManifest();
      delete manifestOmitted.uiExtensions;

      const resEmpty = buildModuleCatalogEntry(manifestEmpty);
      const resOmitted = buildModuleCatalogEntry(manifestOmitted);

      expect(isOk(resEmpty)).toBe(true);
      expect(isOk(resOmitted)).toBe(true);
      if (isOk(resEmpty) && isOk(resOmitted)) {
        expect(resEmpty.value.uiSlotCount).toBe(0);
        expect(resOmitted.value.uiSlotCount).toBe(0);
      }
    });
  });

  describe('configurable flag', () => {
    it('is true when settingsSchema is an object', () => {
      const manifest = createValidManifest({
        settingsSchema: {
          groups: [{ id: 'general', title: 'General Settings' }],
        },
      });

      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.configurable).toBe(true);
      }
    });

    it('is true when settingsSchema is a relative path string', () => {
      const manifest = createValidManifest({
        settingsSchema: 'settings.json',
      });

      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.configurable).toBe(true);
      }
    });

    it('is false when settingsSchema is omitted or undefined', () => {
      const manifestOmitted = createValidManifest();
      delete manifestOmitted.settingsSchema;

      const manifestUndef = createValidManifest({
        settingsSchema: undefined,
      });

      const resOmitted = buildModuleCatalogEntry(manifestOmitted);
      const resUndef = buildModuleCatalogEntry(manifestUndef);

      expect(isOk(resOmitted)).toBe(true);
      expect(isOk(resUndef)).toBe(true);
      if (isOk(resOmitted) && isOk(resUndef)) {
        expect(resOmitted.value.configurable).toBe(false);
        expect(resUndef.value.configurable).toBe(false);
      }
    });
  });

  describe('information privacy / leak prevention', () => {
    it('does not leak entity names, event names, apiPrefix, ui components, or schema paths into serialized result', () => {
      const sensitiveEntities = ['TopSecretEntityA', 'ConfidentialRecordB'];
      const sensitiveEmitted = ['topsecret.event.created', 'crm.deal.unleaked'];
      const sensitiveConsumed = ['banking.secret.payment_processed'];
      const secretApiPrefix = '/api/v1/internal-super-secret-prefix';
      const secretComponent = 'TopSecretCustomWidgetComponent';
      const secretSchemaPath = 'settings.json';

      const manifest = createValidManifest({
        id: 'ru.krona.safe',
        name: 'Безопасный Модуль',
        entities: sensitiveEntities,
        eventsEmitted: sensitiveEmitted,
        eventsConsumed: sensitiveConsumed,
        apiPrefix: secretApiPrefix,
        uiExtensions: [
          { slot: 'public.slot', component: secretComponent },
        ],
        settingsSchema: secretSchemaPath,
      });

      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const serialized = JSON.stringify(res.value);

        for (const entity of sensitiveEntities) {
          expect(serialized).not.toContain(entity);
        }
        for (const ev of sensitiveEmitted) {
          expect(serialized).not.toContain(ev);
        }
        for (const ev of sensitiveConsumed) {
          expect(serialized).not.toContain(ev);
        }
        expect(serialized).not.toContain(secretApiPrefix);
        expect(serialized).not.toContain(secretComponent);
        expect(serialized).not.toContain(secretSchemaPath);

        const keys = Object.keys(res.value).sort();
        expect(keys).toEqual([
          'configurable',
          'consumedEventCount',
          'emittedEventCount',
          'entityCount',
          'moduleId',
          'name',
          'requestedPermissions',
          'requiredModuleIds',
          'uiSlotCount',
          'version',
        ]);
      }
    });
  });

  describe('immutability, prototype safety and throw-free execution', () => {
    it('deeply freezes the result object and array properties', () => {
      const manifest = createValidManifest();
      const res = buildModuleCatalogEntry(manifest);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.requestedPermissions)).toBe(true);
        expect(Object.isFrozen(res.value.requiredModuleIds)).toBe(true);

        expect(() => {
          (res.value as Record<string, unknown>).name = 'Modified';
        }).toThrow(TypeError);
        expect(() => {
          (res.value.requestedPermissions as string[]).push('evil:perm');
        }).toThrow(TypeError);
        expect(() => {
          (res.value.requiredModuleIds as string[]).push('ru.krona.evil');
        }).toThrow(TypeError);
      }
    });

    it('does not mutate the input manifest object', () => {
      const originalManifest = createValidManifest({
        permissions: ['perm:b', 'perm:a'],
        dependencies: ['ru.krona.b', 'ru.krona.a'],
      });
      const snapshot = JSON.parse(JSON.stringify(originalManifest));
      const frozenInput = Object.freeze({
        ...originalManifest,
        permissions: Object.freeze([...(originalManifest.permissions as string[])]),
        dependencies: Object.freeze([...(originalManifest.dependencies as string[])]),
        entities: Object.freeze([...(originalManifest.entities as string[])]),
      });

      const res = buildModuleCatalogEntry(frozenInput);
      expect(isOk(res)).toBe(true);
      expect(originalManifest).toEqual(snapshot);
    });

    it('only reads own properties and is safe against prototype pollution', () => {
      const proto = {
        pollutedId: 'ru.krona.polluted',
        settingsSchema: { groups: [{ id: 'polluted' }] },
        eventsEmitted: ['polluted.event'],
      };

      const manifestWithoutProto = Object.assign(Object.create(proto), {
        id: 'ru.krona.clean',
        name: 'Чистый Модуль',
        dependencies: ['ru.krona.core'],
        permissions: ['clean:read'],
        entities: ['CleanEntity'],
      });

      const res = buildModuleCatalogEntry(manifestWithoutProto);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.moduleId).toBe('ru.krona.clean');
        expect(res.value.configurable).toBe(false);
        expect(res.value.emittedEventCount).toBe(0);
      }
    });

    it('does not throw exceptions when receiving throwing getters or unexpected objects', () => {
      const throwingManifest = {
        get id(): string {
          throw new Error('Explosive getter');
        },
      };

      expect(() => {
        const result = buildModuleCatalogEntry(throwingManifest);
        assertValidationError(result, {
          field: 'manifest',
          reason: 'invalid_manifest',
        });
      }).not.toThrow();
    });
  });
});
