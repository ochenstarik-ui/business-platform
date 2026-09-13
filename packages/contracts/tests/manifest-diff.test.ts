import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  diffBlockManifests,
  type ManifestDiff,
} from '../src/index.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertValidationError(
  result: Result<ManifestDiff, ValidationError>,
  expected: { field?: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.reason}), got Ok`);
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

function assertOk(
  result: Result<ManifestDiff, ValidationError>,
): asserts result is { ok: true; value: ManifestDiff } {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(result.error)}`);
  }
}

function createBaseManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.testmodule',
    name: 'Тестовый модуль',
    dependencies: ['ru.krona.core'],
    permissions: ['test:read'],
    entities: ['TestEntity'],
    ...overrides,
  };
}

describe('FND-CTR-5 — diffBlockManifests', () => {
  describe('валидация входных данных (ветки отказа)', () => {
    it('возвращает Err(prev, invalid_manifest), если prev невалиден', () => {
      const validNext = createBaseManifest();

      assertValidationError(diffBlockManifests(null, validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests(undefined, validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests('not an object', validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests([], validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests(42, validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });

      // Невалидный id (не reverse-DNS)
      assertValidationError(
        diffBlockManifests(createBaseManifest({ id: 'invalid-id' }), validNext),
        { field: 'prev', reason: 'invalid_manifest' },
      );

      // Пропущено обязательное поле entities
      const missingEntities = createBaseManifest();
      delete missingEntities.entities;
      assertValidationError(diffBlockManifests(missingEntities, validNext), {
        field: 'prev',
        reason: 'invalid_manifest',
      });
    });

    it('возвращает Err(next, invalid_manifest), если next невалиден', () => {
      const validPrev = createBaseManifest();

      assertValidationError(diffBlockManifests(validPrev, null), {
        field: 'next',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests(validPrev, undefined), {
        field: 'next',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests(validPrev, 123), {
        field: 'next',
        reason: 'invalid_manifest',
      });

      assertValidationError(diffBlockManifests(validPrev, {}), {
        field: 'next',
        reason: 'invalid_manifest',
      });

      assertValidationError(
        diffBlockManifests(validPrev, createBaseManifest({ id: 'ru.krona' })),
        { field: 'next', reason: 'invalid_manifest' },
      );

      const missingName = createBaseManifest();
      delete missingName.name;
      assertValidationError(diffBlockManifests(validPrev, missingName), {
        field: 'next',
        reason: 'invalid_manifest',
      });
    });

    it('при невалидности обоих аргументов возвращает ошибку на prev', () => {
      assertValidationError(diffBlockManifests(null, null), {
        field: 'prev',
        reason: 'invalid_manifest',
      });
    });

    it('внутрь ошибки не попадает конфиденциальное содержимое входа', () => {
      const secretPayload = {
        id: 'ru.krona.bad',
        secretToken: 'SUPER_SECRET_KEY_12345',
        password: 'DO_NOT_LEAK_PASSWORD',
      };
      const result = diffBlockManifests(secretPayload, createBaseManifest());
      assertValidationError(result, { field: 'prev', reason: 'invalid_manifest' });
      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('SUPER_SECRET_KEY_12345');
      expect(serialized).not.toContain('DO_NOT_LEAK_PASSWORD');
    });

    it('возвращает Err(id, module_mismatch) при несовпадении moduleId', () => {
      const prev = createBaseManifest({ id: 'ru.krona.module.alpha' });
      const next = createBaseManifest({ id: 'ru.krona.module.beta' });

      assertValidationError(diffBlockManifests(prev, next), {
        field: 'id',
        reason: 'module_mismatch',
      });
    });
  });

  describe('версии и moduleId', () => {
    it('заполняет fromVersion и toVersion из манифестов', () => {
      const prev = createBaseManifest({ version: '1.0.0' });
      const next = createBaseManifest({ version: '2.0.0' });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.moduleId).toBe('ru.krona.testmodule');
      expect(res.value.fromVersion).toBe('1.0.0');
      expect(res.value.toVersion).toBe('2.0.0');
    });

    it('подставляет пустую строку при отсутствии version в манифесте', () => {
      const prev = createBaseManifest();
      const next = createBaseManifest();

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.fromVersion).toBe('');
      expect(res.value.toVersion).toBe('');
    });

    it('корректно обрабатывает случай, когда version есть только у одного из манифестов', () => {
      const prevWithoutVer = createBaseManifest();
      const nextWithVer = createBaseManifest({ version: '1.2.3' });

      const res1 = diffBlockManifests(prevWithoutVer, nextWithVer);
      assertOk(res1);
      expect(res1.value.fromVersion).toBe('');
      expect(res1.value.toVersion).toBe('1.2.3');

      const res2 = diffBlockManifests(nextWithVer, prevWithoutVer);
      assertOk(res2);
      expect(res2.value.fromVersion).toBe('1.2.3');
      expect(res2.value.toVersion).toBe('');
    });
  });

  describe('списки: added, removed и неизменные элементы', () => {
    it('правильно вычисляет added и removed для всех списков', () => {
      const prev = createBaseManifest({
        dependencies: ['ru.krona.core', 'ru.krona.auth'],
        permissions: ['perm:read', 'perm:delete'],
        entities: ['User', 'OldEntity'],
        eventsEmitted: ['event:created', 'event:obsolete'],
        eventsConsumed: ['notify:email', 'notify:sms'],
      });

      const next = createBaseManifest({
        dependencies: ['ru.krona.core', 'ru.krona.billing'],
        permissions: ['perm:read', 'perm:write'],
        entities: ['User', 'NewEntity'],
        eventsEmitted: ['event:created', 'event:updated'],
        eventsConsumed: ['notify:email', 'notify:push'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      expect(res.value.dependencies).toEqual({
        added: ['ru.krona.billing'],
        removed: ['ru.krona.auth'],
      });

      expect(res.value.permissions).toEqual({
        added: ['perm:write'],
        removed: ['perm:delete'],
      });

      expect(res.value.entities).toEqual({
        added: ['NewEntity'],
        removed: ['OldEntity'],
      });

      expect(res.value.eventsEmitted).toEqual({
        added: ['event:updated'],
        removed: ['event:obsolete'],
      });

      expect(res.value.eventsConsumed).toEqual({
        added: ['notify:push'],
        removed: ['notify:sms'],
      });
    });

    it('считает отсутствующие опциональные списки пустыми массивами, а не ошибкой', () => {
      const prev = createBaseManifest(); // eventsEmitted and eventsConsumed отсутствуют
      const next = createBaseManifest({
        eventsEmitted: ['order:created'],
        eventsConsumed: ['payment:received'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      expect(res.value.eventsEmitted).toEqual({
        added: ['order:created'],
        removed: [],
      });
      expect(res.value.eventsConsumed).toEqual({
        added: ['payment:received'],
        removed: [],
      });

      // Обратный случай: next опускает опциональные поля
      const resRev = diffBlockManifests(next, prev);
      assertOk(resRev);

      expect(resRev.value.eventsEmitted).toEqual({
        added: [],
        removed: ['order:created'],
      });
      expect(resRev.value.eventsConsumed).toEqual({
        added: [],
        removed: ['payment:received'],
      });
    });

    it('устраняет дубликаты во входных списках', () => {
      const prev = createBaseManifest({
        permissions: ['perm:common', 'perm:old', 'perm:old', 'perm:common'],
        entities: ['Alpha', 'Alpha'],
      });
      const next = createBaseManifest({
        permissions: ['perm:common', 'perm:new', 'perm:new', 'perm:common'],
        entities: ['Alpha', 'Beta', 'Beta'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      expect(res.value.permissions.added).toEqual(['perm:new']);
      expect(res.value.permissions.removed).toEqual(['perm:old']);
      expect(res.value.entities.added).toEqual(['Beta']);
      expect(res.value.entities.removed).toEqual([]);
    });

    it('сортирует элементы в added и removed строго по возрастанию через < и > (не localeCompare)', () => {
      // В Unicode/ASCII кодовых точках: '1' < 'A' < 'B' < '_' < 'a' < 'b'
      // В некоторых локалях 'a' и 'A' перемешиваются при localeCompare.
      const prev = createBaseManifest({
        permissions: ['x:baseline'],
      });
      const next = createBaseManifest({
        permissions: ['x:baseline', 'b', '1', 'A', 'a', '_', 'B', '2'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      const expectedOrder = ['1', '2', 'A', 'B', '_', 'a', 'b'].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      expect(res.value.permissions.added).toEqual(expectedOrder);

      // Проверим removed порядок
      const resRev = diffBlockManifests(next, prev);
      assertOk(resRev);
      expect(resRev.value.permissions.removed).toEqual(expectedOrder);
    });
  });

  describe('apiPrefixChanged', () => {
    it('возвращает null, если apiPrefix совпадает в обоих манифестах', () => {
      const prev = createBaseManifest({ apiPrefix: '/api/v1/test' });
      const next = createBaseManifest({ apiPrefix: '/api/v1/test' });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.apiPrefixChanged).toBeNull();
    });

    it('возвращает null, если apiPrefix отсутствует в обоих манифестах', () => {
      const prev = createBaseManifest();
      const next = createBaseManifest();

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.apiPrefixChanged).toBeNull();
    });

    it('фиксирует появление apiPrefix (from: пустая строка, to: новый префикс)', () => {
      const prev = createBaseManifest();
      const next = createBaseManifest({ apiPrefix: '/api/v2/test' });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.apiPrefixChanged).toEqual({
        from: '',
        to: '/api/v2/test',
      });
    });

    it('фиксирует исчезновение apiPrefix (from: старый префикс, to: пустая строка)', () => {
      const prev = createBaseManifest({ apiPrefix: '/api/v1/test' });
      const next = createBaseManifest();

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.apiPrefixChanged).toEqual({
        from: '/api/v1/test',
        to: '',
      });
    });

    it('фиксирует изменение значения apiPrefix', () => {
      const prev = createBaseManifest({ apiPrefix: '/api/v1/old' });
      const next = createBaseManifest({ apiPrefix: '/api/v2/new' });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.apiPrefixChanged).toEqual({
        from: '/api/v1/old',
        to: '/api/v2/new',
      });
    });
  });

  describe('requiresReconsent (требует повторного согласия)', () => {
    it('true тогда и только тогда, когда permissions.added непуст', () => {
      const prev = createBaseManifest({ permissions: ['perm:read'] });
      const next = createBaseManifest({ permissions: ['perm:read', 'perm:admin'] });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.requiresReconsent).toBe(true);
    });

    it('false, если permissions.added пуст даже при наличии удалённых прав', () => {
      const prev = createBaseManifest({ permissions: ['perm:read', 'perm:delete'] });
      const next = createBaseManifest({ permissions: ['perm:read'] });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.requiresReconsent).toBe(false);
    });

    it('false, если добавлены другие элементы (сущности, события, зависимости), но не права', () => {
      const prev = createBaseManifest({
        permissions: ['perm:read'],
        entities: ['EntityA'],
        eventsEmitted: [],
        dependencies: ['ru.krona.core'],
      });
      const next = createBaseManifest({
        permissions: ['perm:read'],
        entities: ['EntityA', 'EntityB'],
        eventsEmitted: ['event:new'],
        dependencies: ['ru.krona.core', 'ru.krona.extra'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.requiresReconsent).toBe(false);
    });
  });

  describe('hasBreakingRemovals (ломающие удаления)', () => {
    it('true, если непуст permissions.removed', () => {
      const prev = createBaseManifest({ permissions: ['perm:read', 'perm:write'] });
      const next = createBaseManifest({ permissions: ['perm:read'] });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.hasBreakingRemovals).toBe(true);
    });

    it('true, если непуст entities.removed', () => {
      const prev = createBaseManifest({ entities: ['EntityA', 'EntityB'] });
      const next = createBaseManifest({ entities: ['EntityA'] });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.hasBreakingRemovals).toBe(true);
    });

    it('true, если apiPrefixChanged !== null (смена, появление или удаление префикса)', () => {
      const prev = createBaseManifest({ apiPrefix: '/api/v1' });
      const next = createBaseManifest({ apiPrefix: '/api/v2' });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.hasBreakingRemovals).toBe(true);

      const prevNoPrefix = createBaseManifest();
      const nextWithPrefix = createBaseManifest({ apiPrefix: '/api/v1' });
      const res2 = diffBlockManifests(prevNoPrefix, nextWithPrefix);
      assertOk(res2);
      expect(res2.value.hasBreakingRemovals).toBe(true);

      const res3 = diffBlockManifests(nextWithPrefix, prevNoPrefix);
      assertOk(res3);
      expect(res3.value.hasBreakingRemovals).toBe(true);
    });

    it('false, если удалены только события или зависимости (удаление событий не считается ломающим)', () => {
      const prev = createBaseManifest({
        dependencies: ['ru.krona.core', 'ru.krona.unused'],
        eventsEmitted: ['event:old'],
        eventsConsumed: ['event:consumed:old'],
      });
      const next = createBaseManifest({
        dependencies: ['ru.krona.core'],
        eventsEmitted: [],
        eventsConsumed: [],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);
      expect(res.value.hasBreakingRemovals).toBe(false);
    });
  });

  describe('случай «ничего не изменилось»', () => {
    it('возвращает пустые списки и оба флага false при одинаковых манифестах', () => {
      const prev = createBaseManifest({
        version: '1.0.0',
        apiPrefix: '/api/v1',
        dependencies: ['ru.krona.core'],
        permissions: ['perm:read'],
        entities: ['MyEntity'],
        eventsEmitted: ['ev:emitted'],
        eventsConsumed: ['ev:consumed'],
      });
      const next = createBaseManifest({
        version: '1.0.0',
        apiPrefix: '/api/v1',
        dependencies: ['ru.krona.core'],
        permissions: ['perm:read'],
        entities: ['MyEntity'],
        eventsEmitted: ['ev:emitted'],
        eventsConsumed: ['ev:consumed'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      expect(res.value.moduleId).toBe('ru.krona.testmodule');
      expect(res.value.fromVersion).toBe('1.0.0');
      expect(res.value.toVersion).toBe('1.0.0');
      expect(res.value.permissions.added).toEqual([]);
      expect(res.value.permissions.removed).toEqual([]);
      expect(res.value.entities.added).toEqual([]);
      expect(res.value.entities.removed).toEqual([]);
      expect(res.value.eventsEmitted.added).toEqual([]);
      expect(res.value.eventsEmitted.removed).toEqual([]);
      expect(res.value.eventsConsumed.added).toEqual([]);
      expect(res.value.eventsConsumed.removed).toEqual([]);
      expect(res.value.dependencies.added).toEqual([]);
      expect(res.value.dependencies.removed).toEqual([]);
      expect(res.value.apiPrefixChanged).toBeNull();
      expect(res.value.requiresReconsent).toBe(false);
      expect(res.value.hasBreakingRemovals).toBe(false);
    });
  });

  describe('иммутабельность и глубокая заморозка', () => {
    it('не мутирует исходные объекты и массивы', () => {
      const prevDeps = ['ru.krona.core'];
      const prevPerms = ['perm:read'];
      const prevEntities = ['Item'];
      const prev = Object.freeze({
        id: 'ru.krona.testmodule',
        name: 'Модуль',
        dependencies: Object.freeze([...prevDeps]),
        permissions: Object.freeze([...prevPerms]),
        entities: Object.freeze([...prevEntities]),
      });

      const nextDeps = ['ru.krona.core', 'ru.krona.extra'];
      const nextPerms = ['perm:read', 'perm:write'];
      const nextEntities = ['Item', 'SubItem'];
      const next = Object.freeze({
        id: 'ru.krona.testmodule',
        name: 'Модуль',
        dependencies: Object.freeze([...nextDeps]),
        permissions: Object.freeze([...nextPerms]),
        entities: Object.freeze([...nextEntities]),
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      expect(prev.dependencies).toEqual(['ru.krona.core']);
      expect(next.dependencies).toEqual(['ru.krona.core', 'ru.krona.extra']);
    });

    it('глубоко замораживает результат ManifestDiff и все вложенные массивы', () => {
      const prev = createBaseManifest({ apiPrefix: '/api/v1' });
      const next = createBaseManifest({
        apiPrefix: '/api/v2',
        permissions: ['perm:read', 'perm:added'],
        entities: ['TestEntity', 'AddedEntity'],
        eventsEmitted: ['ev:1'],
        eventsConsumed: ['ev:2'],
      });

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      const diff = res.value;
      expect(Object.isFrozen(diff)).toBe(true);

      expect(Object.isFrozen(diff.permissions)).toBe(true);
      expect(Object.isFrozen(diff.permissions.added)).toBe(true);
      expect(Object.isFrozen(diff.permissions.removed)).toBe(true);

      expect(Object.isFrozen(diff.entities)).toBe(true);
      expect(Object.isFrozen(diff.entities.added)).toBe(true);
      expect(Object.isFrozen(diff.entities.removed)).toBe(true);

      expect(Object.isFrozen(diff.eventsEmitted)).toBe(true);
      expect(Object.isFrozen(diff.eventsEmitted.added)).toBe(true);
      expect(Object.isFrozen(diff.eventsEmitted.removed)).toBe(true);

      expect(Object.isFrozen(diff.eventsConsumed)).toBe(true);
      expect(Object.isFrozen(diff.eventsConsumed.added)).toBe(true);
      expect(Object.isFrozen(diff.eventsConsumed.removed)).toBe(true);

      expect(Object.isFrozen(diff.dependencies)).toBe(true);
      expect(Object.isFrozen(diff.dependencies.added)).toBe(true);
      expect(Object.isFrozen(diff.dependencies.removed)).toBe(true);

      if (diff.apiPrefixChanged !== null) {
        expect(Object.isFrozen(diff.apiPrefixChanged)).toBe(true);
      }
    });
  });

  describe('защита от prototype pollution (__proto__ / prototype chain)', () => {
    it('игнорирует свойства из прототипа (учитывает только собственные свойства)', () => {
      const prototypeWithExtra = {
        permissions: ['polluted:perm'],
        eventsEmitted: ['polluted:event'],
        apiPrefix: '/polluted/prefix',
      };

      const prev = Object.create(prototypeWithExtra);
      Object.assign(prev, createBaseManifest({
        permissions: ['real:perm'],
        // eventsEmitted и apiPrefix намеренно не заданы в собственных свойствах
      }));

      const next = Object.create(prototypeWithExtra);
      Object.assign(next, createBaseManifest({
        permissions: ['real:perm'],
      }));

      const res = diffBlockManifests(prev, next);
      assertOk(res);

      // polluted:perm не должно влиять на added или removed
      expect(res.value.permissions.added).toEqual([]);
      expect(res.value.permissions.removed).toEqual([]);

      // eventsEmitted и apiPrefix не должны браться из прототипа
      expect(res.value.eventsEmitted.added).toEqual([]);
      expect(res.value.eventsEmitted.removed).toEqual([]);
      expect(res.value.apiPrefixChanged).toBeNull();
    });
  });

  describe('отсутствие throw и обработка граничных входов', () => {
    it('никогда не бросает исключений при любых типах аргументов', () => {
      const unusualInputs = [
        Symbol('sym'),
        () => {},
        NaN,
        Infinity,
        -Infinity,
        true,
        false,
        new Date(),
        new RegExp('.*'),
        new Map(),
        new Set(),
        BigInt(100),
      ];

      for (const input of unusualInputs) {
        expect(() => diffBlockManifests(input, createBaseManifest())).not.toThrow();
        expect(() => diffBlockManifests(createBaseManifest(), input)).not.toThrow();
        expect(() => diffBlockManifests(input, input)).not.toThrow();
      }
    });
  });
});
