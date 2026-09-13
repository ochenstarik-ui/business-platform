import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  toModuleHttpResponse,
  type ModuleHttpOutcome,
} from '../src/module-http.js';

describe('toModuleHttpResponse unit tests (FND-API-5)', () => {
  describe('Requirement 1: Input validation (fail closed)', () => {
    it('returns ValidationError(field: decision, reason: invalid_type) for non-objects', () => {
      const nonObjects = [
        undefined,
        null,
        42,
        0,
        -1,
        NaN,
        Infinity,
        '',
        'dispatch',
        'not_found',
        true,
        false,
        Symbol('test'),
        100n,
        () => {},
      ];

      for (const value of nonObjects) {
        const result = toModuleHttpResponse(value);
        expect(isErr(result), `expected err for ${String(value)}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('decision');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns ValidationError(field: decision, reason: invalid_type) for arrays', () => {
      const arrays = [
        [],
        ['dispatch'],
        [{ kind: 'dispatch', moduleId: 'mod', rest: '/path' }],
      ];

      for (const arr of arrays) {
        const result = toModuleHttpResponse(arr);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('decision');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns ValidationError(field: decision, reason: invalid_type) when kind is missing or not a string', () => {
      const invalidKindObjects = [
        {},
        { moduleId: 'ru.krona.test', rest: '/test' },
        { kind: undefined },
        { kind: null },
        { kind: 123 },
        { kind: true },
        { kind: false },
        { kind: {} },
        { kind: [] },
        { kind: Symbol('dispatch') },
      ];

      for (const obj of invalidKindObjects) {
        const result = toModuleHttpResponse(obj);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('decision');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns ValidationError(field: kind, reason: invalid_value) for unknown kinds (fail closed)', () => {
      const unknownKinds = [
        'unknown',
        'DISPATCH',
        'Dispatch',
        'notfound',
        'FORBIDDEN',
        'UNAVAILABLE',
        'proceed',
        'respond',
        'redirect',
        'error',
        'internal_error',
        '__proto__',
        'constructor',
        'toString',
        'value',
      ];

      for (const kind of unknownKinds) {
        const result = toModuleHttpResponse({ kind });
        expect(isErr(result), `expected err for kind: ${kind}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('kind');
          expect(result.error.details.reason).toBe('invalid_value');
        }
      }
    });
  });

  describe('Requirement 2: kind: dispatch -> proceed', () => {
    it('returns proceed outcome for valid dispatch decision', () => {
      const decision = {
        kind: 'dispatch',
        moduleId: 'ru.krona.billing',
        rest: '/invoices/inv-100',
      };

      const result = toModuleHttpResponse(decision);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.kind).toBe('proceed');
        if (result.value.kind === 'proceed') {
          expect(result.value.moduleId).toBe('ru.krona.billing');
          expect(result.value.rest).toBe('/invoices/inv-100');
        }
      }
    });

    it('returns proceed outcome with empty rest string', () => {
      const decision = {
        kind: 'dispatch',
        moduleId: 'ru.krona.crm',
        rest: '',
      };

      const result = toModuleHttpResponse(decision);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.crm',
          rest: '',
        });
      }
    });

    it('does not leak extra properties into proceed outcome', () => {
      const decision = {
        kind: 'dispatch',
        moduleId: 'ru.krona.crm',
        rest: '/customers',
        extraSecret: 'confidential',
        tenantId: 't-123',
      };

      const result = toModuleHttpResponse(decision);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.crm',
          rest: '/customers',
        });
        expect('extraSecret' in (result.value as Record<string, unknown>)).toBe(false);
        expect('tenantId' in (result.value as Record<string, unknown>)).toBe(false);
      }
    });

    it('returns ValidationError(reason: invalid_type) if moduleId is missing or not a string', () => {
      const invalidModuleIds = [
        { kind: 'dispatch', rest: '/test' },
        { kind: 'dispatch', moduleId: null, rest: '/test' },
        { kind: 'dispatch', moduleId: undefined, rest: '/test' },
        { kind: 'dispatch', moduleId: 123, rest: '/test' },
        { kind: 'dispatch', moduleId: true, rest: '/test' },
        { kind: 'dispatch', moduleId: {}, rest: '/test' },
        { kind: 'dispatch', moduleId: [], rest: '/test' },
      ];

      for (const input of invalidModuleIds) {
        const result = toModuleHttpResponse(input);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns ValidationError(reason: invalid_type) if rest is missing or not a string', () => {
      const invalidRests = [
        { kind: 'dispatch', moduleId: 'ru.krona.billing' },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: null },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: undefined },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: 456 },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: false },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: {} },
        { kind: 'dispatch', moduleId: 'ru.krona.billing', rest: [] },
      ];

      for (const input of invalidRests) {
        const result = toModuleHttpResponse(input);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });
  });

  describe('Requirement 3: kind: not_found -> 404 not_found', () => {
    it('returns respond 404 with status not_found', () => {
      const decision = { kind: 'not_found' };
      const result = toModuleHttpResponse(decision);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.kind).toBe('respond');
        if (result.value.kind === 'respond') {
          expect(result.value.statusCode).toBe(404);
          expect(result.value.body).toEqual({ status: 'not_found' });
        }
      }
    });

    it('ignores extraneous fields on not_found decision', () => {
      const decision = { kind: 'not_found', path: '/unknown/module', tenant: 't1' };
      const result = toModuleHttpResponse(decision);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }
    });
  });

  describe('Requirement 4: kind: forbidden -> identical to not_found (404 not_found)', () => {
    it('returns 404 not_found instead of 403 forbidden', () => {
      const decision = { kind: 'forbidden' };
      const result = toModuleHttpResponse(decision);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.kind).toBe('respond');
        if (result.value.kind === 'respond') {
          expect(result.value.statusCode).toBe(404);
          expect(result.value.statusCode).not.toBe(403);
          expect(result.value.body).toEqual({ status: 'not_found' });
          expect(result.value.body.status).not.toBe('forbidden');
        }
      }
    });

    it('is deeply equal to not_found response to prevent module enumeration', () => {
      const notFoundResult = toModuleHttpResponse({ kind: 'not_found' });
      const forbiddenResult = toModuleHttpResponse({ kind: 'forbidden' });

      expect(isOk(notFoundResult)).toBe(true);
      expect(isOk(forbiddenResult)).toBe(true);

      if (isOk(notFoundResult) && isOk(forbiddenResult)) {
        expect(forbiddenResult.value).toEqual(notFoundResult.value);
        expect(forbiddenResult.value.statusCode).toBe(notFoundResult.value.statusCode);
        expect(forbiddenResult.value.body).toEqual(notFoundResult.value.body);
      }
    });

    it('produces identical outcome even if forbidden decision has extra properties', () => {
      const notFoundResult = toModuleHttpResponse({ kind: 'not_found' });
      const forbiddenWithDetails = toModuleHttpResponse({
        kind: 'forbidden',
        reason: 'permission_denied',
        permission: 'billing.invoices.write',
        moduleId: 'ru.krona.billing',
      });

      expect(isOk(notFoundResult)).toBe(true);
      expect(isOk(forbiddenWithDetails)).toBe(true);

      if (isOk(notFoundResult) && isOk(forbiddenWithDetails)) {
        expect(forbiddenWithDetails.value).toEqual(notFoundResult.value);
      }
    });
  });

  describe('Requirement 5: kind: unavailable -> 503 module_unavailable', () => {
    it('returns respond 503 with status module_unavailable', () => {
      const decision = { kind: 'unavailable' };
      const result = toModuleHttpResponse(decision);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.kind).toBe('respond');
        if (result.value.kind === 'respond') {
          expect(result.value.statusCode).toBe(503);
          expect(result.value.statusCode).not.toBe(500);
          expect(result.value.statusCode).not.toBe(404);
          expect(result.value.body).toEqual({ status: 'module_unavailable' });
          expect(result.value.body.status).not.toBe('unavailable');
        }
      }
    });

    it('ignores extraneous fields on unavailable decision', () => {
      const decision = {
        kind: 'unavailable',
        moduleId: 'ru.krona.reports',
        reason: 'disabled_by_admin',
      };
      const result = toModuleHttpResponse(decision);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual({
          kind: 'respond',
          statusCode: 503,
          body: { status: 'module_unavailable' },
        });
      }
    });
  });

  describe('Requirement 6: No moduleId leakage in any respond body', () => {
    it('ensures serialized body never contains moduleId for unavailable', () => {
      const secretModuleId = 'ru.krona.secret.payroll.v2';
      const result = toModuleHttpResponse({
        kind: 'unavailable',
        moduleId: secretModuleId,
      });

      expect(isOk(result)).toBe(true);
      if (isOk(result) && result.value.kind === 'respond') {
        const serializedBody = JSON.stringify(result.value.body);
        expect(serializedBody).not.toContain(secretModuleId);
        expect(serializedBody).not.toContain('payroll');
        expect('moduleId' in result.value.body).toBe(false);
        expect('moduleId' in (result.value as Record<string, unknown>)).toBe(false);
        expect(Object.keys(result.value.body)).toEqual(['status']);
      }
    });

    it('ensures serialized body never contains moduleId for forbidden', () => {
      const secretModuleId = 'ru.krona.restricted.admin.v1';
      const result = toModuleHttpResponse({
        kind: 'forbidden',
        moduleId: secretModuleId,
      });

      expect(isOk(result)).toBe(true);
      if (isOk(result) && result.value.kind === 'respond') {
        const serializedBody = JSON.stringify(result.value.body);
        expect(serializedBody).not.toContain(secretModuleId);
        expect(serializedBody).not.toContain('restricted');
        expect('moduleId' in result.value.body).toBe(false);
        expect('moduleId' in (result.value as Record<string, unknown>)).toBe(false);
        expect(Object.keys(result.value.body)).toEqual(['status']);
      }
    });

    it('ensures serialized body never contains moduleId for not_found', () => {
      const secretModuleId = 'ru.krona.stealth.analytics';
      const result = toModuleHttpResponse({
        kind: 'not_found',
        moduleId: secretModuleId,
      });

      expect(isOk(result)).toBe(true);
      if (isOk(result) && result.value.kind === 'respond') {
        const serializedBody = JSON.stringify(result.value.body);
        expect(serializedBody).not.toContain(secretModuleId);
        expect(serializedBody).not.toContain('stealth');
        expect('moduleId' in result.value.body).toBe(false);
        expect('moduleId' in (result.value as Record<string, unknown>)).toBe(false);
        expect(Object.keys(result.value.body)).toEqual(['status']);
      }
    });
  });

  describe('Requirement 7: Immutability and prototype safety', () => {
    it('freezes outcome object and outcome body', () => {
      const proceed = toModuleHttpResponse({
        kind: 'dispatch',
        moduleId: 'ru.krona.billing',
        rest: '/invoices',
      });
      expect(isOk(proceed)).toBe(true);
      if (isOk(proceed)) {
        expect(Object.isFrozen(proceed.value)).toBe(true);
      }

      const notFound = toModuleHttpResponse({ kind: 'not_found' });
      expect(isOk(notFound)).toBe(true);
      if (isOk(notFound) && notFound.value.kind === 'respond') {
        expect(Object.isFrozen(notFound.value)).toBe(true);
        expect(Object.isFrozen(notFound.value.body)).toBe(true);
      }

      const forbidden = toModuleHttpResponse({ kind: 'forbidden' });
      expect(isOk(forbidden)).toBe(true);
      if (isOk(forbidden) && forbidden.value.kind === 'respond') {
        expect(Object.isFrozen(forbidden.value)).toBe(true);
        expect(Object.isFrozen(forbidden.value.body)).toBe(true);
      }

      const unavailable = toModuleHttpResponse({ kind: 'unavailable' });
      expect(isOk(unavailable)).toBe(true);
      if (isOk(unavailable) && unavailable.value.kind === 'respond') {
        expect(Object.isFrozen(unavailable.value)).toBe(true);
        expect(Object.isFrozen(unavailable.value.body)).toBe(true);
      }
    });

    it('does not mutate input decision object', () => {
      const input = {
        kind: 'dispatch',
        moduleId: 'ru.krona.test',
        rest: '/items',
        meta: { tag: 'initial' },
      };
      const snapshot = JSON.stringify(input);

      toModuleHttpResponse(input);
      expect(JSON.stringify(input)).toBe(snapshot);
    });

    it('works safely with null-prototype objects', () => {
      const dispatchNullProto = Object.create(null);
      dispatchNullProto.kind = 'dispatch';
      dispatchNullProto.moduleId = 'ru.krona.nullproto';
      dispatchNullProto.rest = '/route';

      const resultProceed = toModuleHttpResponse(dispatchNullProto);
      expect(isOk(resultProceed)).toBe(true);
      if (isOk(resultProceed)) {
        expect(resultProceed.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.nullproto',
          rest: '/route',
        });
      }

      const notFoundNullProto = Object.create(null);
      notFoundNullProto.kind = 'not_found';

      const resultNotFound = toModuleHttpResponse(notFoundNullProto);
      expect(isOk(resultNotFound)).toBe(true);
      if (isOk(resultNotFound)) {
        expect(resultNotFound.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }
    });

    it('is resilient against shadowed hasOwnProperty property', () => {
      const shadowed = {
        hasOwnProperty: null,
        kind: 'unavailable',
      };

      const result = toModuleHttpResponse(shadowed);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual({
          kind: 'respond',
          statusCode: 503,
          body: { status: 'module_unavailable' },
        });
      }
    });

    it('does not accept inherited prototype properties as own properties', () => {
      const proto = {
        kind: 'dispatch',
        moduleId: 'ru.krona.inherited',
        rest: '/inherited',
      };
      const objWithoutOwnProperties = Object.create(proto);

      const result = toModuleHttpResponse(objWithoutOwnProperties);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error.details.field).toBe('decision');
        expect(result.error.details.reason).toBe('invalid_type');
      }
    });
  });

  describe('Requirement 8: Error handling and security of error details', () => {
    it('never throws even when property access throws an exception', () => {
      const poison = {
        get kind(): string {
          throw new Error('boom');
        },
      };

      let result: ReturnType<typeof toModuleHttpResponse> | undefined;
      expect(() => {
        result = toModuleHttpResponse(poison);
      }).not.toThrow();

      expect(result).toBeDefined();
      expect(isErr(result!)).toBe(true);
      if (isErr(result!)) {
        expect(result!.error).toBeInstanceOf(ValidationError);
      }
    });

    it('does not reflect user input or malicious strings into error details', () => {
      const malicious = {
        kind: '<script>alert("xss")</script>; DROP TABLE users;--',
      };

      const result = toModuleHttpResponse(malicious);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error.details).toEqual({
          field: 'kind',
          reason: 'invalid_value',
        });
        const detailsString = JSON.stringify(result.error.details);
        expect(detailsString).not.toContain('<script>');
        expect(detailsString).not.toContain('DROP TABLE');
      }
    });
  });

  describe('Mutation sensitivity check', () => {
    it('mutations of status codes, status strings or response structures fail tests', () => {
      const checkContractTypes = (outcome: ModuleHttpOutcome) => {
        if (outcome.kind === 'proceed') {
          expect(typeof outcome.moduleId).toBe('string');
          expect(typeof outcome.rest).toBe('string');
        } else {
          expect(outcome.statusCode === 404 || outcome.statusCode === 503).toBe(true);
          expect(
            outcome.body.status === 'not_found' ||
              outcome.body.status === 'module_unavailable',
          ).toBe(true);
        }
      };

      const p = toModuleHttpResponse({
        kind: 'dispatch',
        moduleId: 'ru.krona.test',
        rest: '/path',
      });
      if (isOk(p)) checkContractTypes(p.value);

      const nf = toModuleHttpResponse({ kind: 'not_found' });
      if (isOk(nf)) checkContractTypes(nf.value);

      const fb = toModuleHttpResponse({ kind: 'forbidden' });
      if (isOk(fb)) checkContractTypes(fb.value);

      const un = toModuleHttpResponse({ kind: 'unavailable' });
      if (isOk(un)) checkContractTypes(un.value);
    });
  });
});
