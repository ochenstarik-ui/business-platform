import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { PromoteRequest } from '../src/BlockContract.js';
import { validatePromoteRequest } from '../src/validate-promote.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertValidationError(
  result: Result<PromoteRequest, ValidationError>,
  expected: { field: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.field}:${expected.reason}), got Ok`);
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
  result: Result<PromoteRequest, ValidationError>,
  expected: PromoteRequest,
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

const baseRequest = (): Record<string, unknown> => ({
  sourceType: 'communication.Message',
  sourceId: 'msg-001',
  target: 'crm.Deal',
});

const defaultAllowed = ['crm.Deal', 'helpdesk.Ticket'] as const;

describe('FND-CTR-9 — validatePromoteRequest', () => {
  describe('1. input and allowedTargets shape validation', () => {
    it('rejects non-object or null input with request:invalid_type', () => {
      const badInputs = [
        null,
        undefined,
        42,
        'string',
        true,
        false,
        Symbol('req'),
        BigInt(100),
        () => {},
      ];
      for (const input of badInputs) {
        assertValidationError(validatePromoteRequest(input, defaultAllowed), {
          field: 'request',
          reason: 'invalid_type',
        });
      }
    });

    it('rejects array input with request:invalid_type', () => {
      assertValidationError(validatePromoteRequest([], defaultAllowed), {
        field: 'request',
        reason: 'invalid_type',
      });
      assertValidationError(validatePromoteRequest([baseRequest()], defaultAllowed), {
        field: 'request',
        reason: 'invalid_type',
      });
    });

    it('rejects non-array allowedTargets with allowedTargets:invalid_type', () => {
      const badTargets = [null, undefined, 'crm.Deal', 42, true, false, {}];
      for (const allowed of badTargets) {
        assertValidationError(
          validatePromoteRequest(baseRequest(), allowed as unknown as readonly string[]),
          {
            field: 'allowedTargets',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('accepts empty array of allowedTargets (fails target_not_allowed if target not in it)', () => {
      assertValidationError(validatePromoteRequest(baseRequest(), []), {
        field: 'target',
        reason: 'target_not_allowed',
      });
    });
  });

  describe('2. required fields presence', () => {
    it('rejects missing or non-string sourceType with sourceType:invalid_format', () => {
      const req1 = baseRequest();
      delete req1.sourceType;
      assertValidationError(validatePromoteRequest(req1, defaultAllowed), {
        field: 'sourceType',
        reason: 'invalid_format',
      });

      const badTypes = [null, undefined, 123, true, {}, []];
      for (const val of badTypes) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), sourceType: val }, defaultAllowed),
          {
            field: 'sourceType',
            reason: 'invalid_format',
          },
        );
      }
    });

    it('rejects missing or non-string sourceId with sourceId:invalid_value', () => {
      const req1 = baseRequest();
      delete req1.sourceId;
      assertValidationError(validatePromoteRequest(req1, defaultAllowed), {
        field: 'sourceId',
        reason: 'invalid_value',
      });

      const badTypes = [null, undefined, 123, true, {}, []];
      for (const val of badTypes) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), sourceId: val }, defaultAllowed),
          {
            field: 'sourceId',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects missing or non-string target with target:invalid_format', () => {
      const req1 = baseRequest();
      delete req1.target;
      assertValidationError(validatePromoteRequest(req1, defaultAllowed), {
        field: 'target',
        reason: 'invalid_format',
      });

      const badTypes = [null, undefined, 123, true, {}, []];
      for (const val of badTypes) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), target: val }, defaultAllowed),
          {
            field: 'target',
            reason: 'invalid_format',
          },
        );
      }
    });
  });

  describe('3. sourceType format validation (<block>.<Entity>)', () => {
    it('rejects invalid sourceType format with invalid_format', () => {
      const badSourceTypes = [
        '',
        '   ',
        'communication',
        '.Message',
        'communication.',
        'communication..Message',
        'Communication.Message',
        'COMMUNICATION.Message',
        'communication.message',
        'crm.deal',
        'crm.123',
        '123.Deal',
        'crm._Deal',
        '_crm.Deal',
        ' crm.Deal',
        'crm.Deal ',
        'crm.Deal\n',
        'crm/Deal',
        'crm:Deal',
        'crm#Deal',
        'crm.Deal.Extra',
      ];
      for (const sourceType of badSourceTypes) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), sourceType }, defaultAllowed),
          {
            field: 'sourceType',
            reason: 'invalid_format',
          },
        );
      }
    });

    it('accepts valid sourceType formats', () => {
      const validSourceTypes = [
        'communication.Message',
        'helpdesk.Ticket',
        'billing.Invoice',
        'tasks.TaskItem',
      ];
      for (const sourceType of validSourceTypes) {
        const res = validatePromoteRequest(
          { ...baseRequest(), sourceType, target: 'crm.Deal' },
          defaultAllowed,
        );
        expect(isOk(res)).toBe(true);
      }
    });
  });

  describe('4. sourceId validation (non-empty, trimmed, <= 200 chars)', () => {
    it('rejects empty or whitespace-only sourceId with invalid_value', () => {
      const badSourceIds = ['', ' ', '   ', '\t', '\n'];
      for (const sourceId of badSourceIds) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), sourceId }, defaultAllowed),
          {
            field: 'sourceId',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects sourceId with leading or trailing whitespace with invalid_value', () => {
      const badSourceIds = [' msg-001', 'msg-001 ', '\tmsg-001', 'msg-001\n', '  msg-001  '];
      for (const sourceId of badSourceIds) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), sourceId }, defaultAllowed),
          {
            field: 'sourceId',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects sourceId exceeding 200 characters with invalid_value', () => {
      const longSourceId = 'a'.repeat(201);
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), sourceId: longSourceId }, defaultAllowed),
        {
          field: 'sourceId',
          reason: 'invalid_value',
        },
      );
    });

    it('accepts sourceId up to 200 characters and various valid patterns', () => {
      const validIds = [
        '1',
        'msg-001',
        'uuid-1234-5678-90ab-cdef',
        'user_42:task_99',
        'a'.repeat(200),
      ];
      for (const sourceId of validIds) {
        const res = validatePromoteRequest({ ...baseRequest(), sourceId }, defaultAllowed);
        expect(isOk(res)).toBe(true);
      }
    });
  });

  describe('5. target format and allowedTargets validation', () => {
    it('rejects invalid target format with target:invalid_format', () => {
      const badTargets = [
        '',
        '   ',
        'Deal',
        '.Deal',
        'crm.',
        'crm..Deal',
        'Crm.Deal',
        'CRM.Deal',
        'crm.deal',
        ' crm.Deal',
        'crm.Deal ',
        'crm:Deal',
        'crm/Deal',
      ];
      for (const target of badTargets) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), target }, defaultAllowed),
          {
            field: 'target',
            reason: 'invalid_format',
          },
        );
      }
    });

    it('rejects valid target format not present in allowedTargets with target:target_not_allowed', () => {
      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), target: 'crm.Deal' },
          ['helpdesk.Ticket'],
        ),
        {
          field: 'target',
          reason: 'target_not_allowed',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), target: 'billing.Invoice' },
          defaultAllowed,
        ),
        {
          field: 'target',
          reason: 'target_not_allowed',
        },
      );
    });
  });

  describe('6. target === sourceType self-promote rejection', () => {
    it('rejects target === sourceType with target:same_type', () => {
      assertValidationError(
        validatePromoteRequest(
          {
            sourceType: 'crm.Deal',
            sourceId: 'deal-100',
            target: 'crm.Deal',
          },
          ['crm.Deal'],
        ),
        {
          field: 'target',
          reason: 'same_type',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          {
            sourceType: 'helpdesk.Ticket',
            sourceId: 't-100',
            target: 'helpdesk.Ticket',
          },
          ['crm.Deal', 'helpdesk.Ticket'],
        ),
        {
          field: 'target',
          reason: 'same_type',
        },
      );
    });
  });

  describe('7. idempotencyKey validation (optional, ^[A-Za-z0-9_-]{8,128}$)', () => {
    it('accepts request without idempotencyKey', () => {
      const req = baseRequest();
      delete req.idempotencyKey;
      const res = validatePromoteRequest(req, defaultAllowed);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect('idempotencyKey' in res.value).toBe(false);
      }
    });

    it('accepts request with undefined idempotencyKey and does not output it', () => {
      const req = { ...baseRequest(), idempotencyKey: undefined };
      const res = validatePromoteRequest(req, defaultAllowed);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect('idempotencyKey' in res.value).toBe(false);
      }
    });

    it('rejects non-string idempotencyKey with invalid_value', () => {
      const badTypes = [12345678, true, false, null, {}, []];
      for (const idempotencyKey of badTypes) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), idempotencyKey }, defaultAllowed),
          {
            field: 'idempotencyKey',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects empty or whitespace-only idempotencyKey with invalid_value', () => {
      const badKeys = ['', ' ', '        '];
      for (const idempotencyKey of badKeys) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), idempotencyKey }, defaultAllowed),
          {
            field: 'idempotencyKey',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects idempotencyKey shorter than 8 characters with invalid_value', () => {
      const shortKeys = ['1', '1234567', 'a-B_9z'];
      for (const idempotencyKey of shortKeys) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), idempotencyKey }, defaultAllowed),
          {
            field: 'idempotencyKey',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects idempotencyKey longer than 128 characters with invalid_value', () => {
      const longKey = 'a'.repeat(129);
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), idempotencyKey: longKey }, defaultAllowed),
        {
          field: 'idempotencyKey',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects idempotencyKey with disallowed characters with invalid_value', () => {
      const invalidCharsKeys = [
        'key 12345678',
        'key:12345678',
        'key.12345678',
        'key/12345678',
        'key@12345678',
        'key!12345678',
        'key#12345678',
        'key$12345678',
        'key*12345678',
        'key+12345678',
        'key=12345678',
      ];
      for (const idempotencyKey of invalidCharsKeys) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), idempotencyKey }, defaultAllowed),
          {
            field: 'idempotencyKey',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('accepts valid idempotencyKey of length 8 to 128 with valid characters', () => {
      const validKeys = [
        '12345678',
        'a'.repeat(128),
        'Idemp_Key-12345',
        'abcdefgh-1234_WXYZ',
      ];
      for (const idempotencyKey of validKeys) {
        const res = validatePromoteRequest(
          { ...baseRequest(), idempotencyKey },
          defaultAllowed,
        );
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.idempotencyKey).toBe(idempotencyKey);
        }
      }
    });
  });

  describe('8. payload validation (optional, object, no unsafe keys)', () => {
    it('accepts request without payload', () => {
      const req = baseRequest();
      delete req.payload;
      const res = validatePromoteRequest(req, defaultAllowed);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect('payload' in res.value).toBe(false);
      }
    });

    it('accepts request with undefined payload and does not output it', () => {
      const req = { ...baseRequest(), payload: undefined };
      const res = validatePromoteRequest(req, defaultAllowed);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect('payload' in res.value).toBe(false);
      }
    });

    it('rejects non-object payload with payload:invalid_type', () => {
      const badPayloads = ['string', 123, true, false, null];
      for (const payload of badPayloads) {
        assertValidationError(
          validatePromoteRequest({ ...baseRequest(), payload }, defaultAllowed),
          {
            field: 'payload',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects array payload with payload:invalid_type', () => {
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: [] }, defaultAllowed),
        {
          field: 'payload',
          reason: 'invalid_type',
        },
      );
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: [{ a: 1 }] }, defaultAllowed),
        {
          field: 'payload',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects payload with unsafe keys (__proto__, constructor, prototype) with unsafe_key', () => {
      const protoPayload = { ['__proto__']: { admin: true } };
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: protoPayload }, defaultAllowed),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );

      const jsonProtoPayload = JSON.parse('{"__proto__": {"polluted": true}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: jsonProtoPayload }, defaultAllowed),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), payload: { constructor: 'evil' } },
          defaultAllowed,
        ),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), payload: { title: 'Deal', constructor: 123 } },
          defaultAllowed,
        ),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), payload: { prototype: { evil: true } } },
          defaultAllowed,
        ),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );

      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), payload: { amount: 100, prototype: null } },
          defaultAllowed,
        ),
        {
          field: 'payload',
          reason: 'unsafe_key',
        },
      );
    });

    it('accepts valid payload with arbitrary safe fields and does not validate values inside', () => {
      const validPayloads = [
        {},
        { title: 'New Deal', amount: 5000 },
        { active: true, tags: ['urgent', 'crm'], meta: { nested: { count: 1 } } },
        { nullVal: null, zero: 0, emptyStr: '' },
      ];
      for (const payload of validPayloads) {
        const res = validatePromoteRequest({ ...baseRequest(), payload }, defaultAllowed);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.payload).toEqual(payload);
        }
      }
    });
  });

  describe('9. normalized output, immutability, and deep freezing', () => {
    it('strips extraneous fields and returns normalized PromoteRequest', () => {
      const input = {
        sourceType: 'communication.Message',
        sourceId: 'msg-001',
        target: 'crm.Deal',
        unknownProperty: 'should_be_stripped',
        maliciousAdminFlag: true,
        extraTokens: 99999,
      };

      const res = validatePromoteRequest(input, defaultAllowed);
      assertOk(res, {
        sourceType: 'communication.Message',
        sourceId: 'msg-001',
        target: 'crm.Deal',
      });

      if (isOk(res)) {
        expect('unknownProperty' in res.value).toBe(false);
        expect('maliciousAdminFlag' in res.value).toBe(false);
        expect('extraTokens' in res.value).toBe(false);
      }
    });

    it('does not mutate original input or nested payload', () => {
      const originalPayload = { title: 'Ticket', details: { note: 'important' } };
      const originalInput = {
        sourceType: 'communication.Message',
        sourceId: 'msg-001',
        target: 'crm.Deal',
        idempotencyKey: 'idemp_key_123',
        payload: originalPayload,
        extraField: 'extra',
      };

      const clone = JSON.parse(JSON.stringify(originalInput));
      const res = validatePromoteRequest(originalInput, defaultAllowed);
      expect(isOk(res)).toBe(true);

      expect(originalInput).toEqual(clone);
      expect(Object.isFrozen(originalInput)).toBe(false);
      expect(Object.isFrozen(originalPayload)).toBe(false);
    });

    it('deeply freezes the result object and nested payload', () => {
      const res = validatePromoteRequest(
        {
          sourceType: 'communication.Message',
          sourceId: 'msg-001',
          target: 'crm.Deal',
          idempotencyKey: 'idemp_key_123',
          payload: {
            dealTitle: 'Big Deal',
            nested: {
              tags: ['important', 'enterprise'],
            },
          },
        },
        defaultAllowed,
      );

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.payload)).toBe(true);
        expect(Object.isFrozen((res.value.payload as Record<string, unknown>).nested)).toBe(true);

        expect(() => {
          (res.value as Record<string, unknown>).sourceId = 'mutated';
        }).toThrow();

        expect(() => {
          (res.value.payload as Record<string, unknown>).dealTitle = 'mutated';
        }).toThrow();
      }
    });
  });

  describe('10. error details hygiene (Req 9 - no value leaks)', () => {
    it('never leaks sourceId or idempotencyKey values in error details or message', () => {
      const sensitiveId = 'super-secret-user-id-99999 ';
      const resId = validatePromoteRequest(
        { ...baseRequest(), sourceId: sensitiveId },
        defaultAllowed,
      );
      expect(isErr(resId)).toBe(true);
      if (isErr(resId)) {
        expect(resId.error.details).toEqual({
          field: 'sourceId',
          reason: 'invalid_value',
        });
        expect(resId.error.message).not.toContain('super-secret');
      }

      const sensitiveKey = 'secret:token:cannot:leak';
      const resKey = validatePromoteRequest(
        { ...baseRequest(), idempotencyKey: sensitiveKey },
        defaultAllowed,
      );
      expect(isErr(resKey)).toBe(true);
      if (isErr(resKey)) {
        expect(resKey.error.details).toEqual({
          field: 'idempotencyKey',
          reason: 'invalid_value',
        });
        expect(resKey.error.message).not.toContain('secret:token');
      }
    });
  });

  describe('11. own properties checking (Req 10)', () => {
    it('ignores inherited properties on prototype chain for required fields', () => {
      const proto = {
        sourceType: 'communication.Message',
        sourceId: 'msg-001',
        target: 'crm.Deal',
      };
      const req = Object.create(proto);
      const res = validatePromoteRequest(req, defaultAllowed);
      expect(isErr(res)).toBe(true);
    });

    it('works properly with Object.create(null) objects having own properties', () => {
      const nullProtoReq = Object.create(null);
      nullProtoReq.sourceType = 'communication.Message';
      nullProtoReq.sourceId = 'msg-001';
      nullProtoReq.target = 'crm.Deal';

      const res = validatePromoteRequest(nullProtoReq, defaultAllowed);
      assertOk(res, {
        sourceType: 'communication.Message',
        sourceId: 'msg-001',
        target: 'crm.Deal',
      });
    });

    it('works properly with payload created with Object.create(null)', () => {
      const nullProtoPayload = Object.create(null);
      nullProtoPayload.title = 'Ticket';
      nullProtoPayload.priority = 'high';

      const res = validatePromoteRequest(
        { ...baseRequest(), payload: nullProtoPayload },
        defaultAllowed,
      );
      expect(isOk(res)).toBe(true);
    });
  });

  describe('12. full happy path combinations', () => {
    it('validates minimal promote request', () => {
      const res = validatePromoteRequest(
        {
          sourceType: 'communication.Message',
          sourceId: 'msg-123',
          target: 'crm.Deal',
        },
        ['crm.Deal', 'helpdesk.Ticket'],
      );
      assertOk(res, {
        sourceType: 'communication.Message',
        sourceId: 'msg-123',
        target: 'crm.Deal',
      });
    });

    it('validates promote request with idempotencyKey', () => {
      const res = validatePromoteRequest(
        {
          sourceType: 'communication.Message',
          sourceId: 'msg-123',
          target: 'crm.Deal',
          idempotencyKey: 'idem_key_abcdef',
        },
        ['crm.Deal'],
      );
      assertOk(res, {
        sourceType: 'communication.Message',
        sourceId: 'msg-123',
        target: 'crm.Deal',
        idempotencyKey: 'idem_key_abcdef',
      });
    });

    it('validates promote request with payload', () => {
      const res = validatePromoteRequest(
        {
          sourceType: 'communication.Message',
          sourceId: 'msg-123',
          target: 'crm.Deal',
          payload: { dealName: 'Enterprise Contract', value: 100000 },
        },
        ['crm.Deal'],
      );
      assertOk(res, {
        sourceType: 'communication.Message',
        sourceId: 'msg-123',
        target: 'crm.Deal',
        payload: { dealName: 'Enterprise Contract', value: 100000 },
      });
    });

    it('validates promote request with both idempotencyKey and payload', () => {
      const res = validatePromoteRequest(
        {
          sourceType: 'helpdesk.Ticket',
          sourceId: 't-999',
          target: 'crm.Deal',
          idempotencyKey: 'idemp-req-2026',
          payload: { summary: 'Escalation' },
        },
        ['crm.Deal'],
      );
      assertOk(res, {
        sourceType: 'helpdesk.Ticket',
        sourceId: 't-999',
        target: 'crm.Deal',
        idempotencyKey: 'idemp-req-2026',
        payload: { summary: 'Escalation' },
      });
    });
  });

  describe('13. FND-CTR-10 — recursive unsafe keys and cycle protection in payload', () => {
    it('rejects root unsafe keys created via JSON.parse with unsafe_key', () => {
      const rootProto = JSON.parse('{"__proto__": {"admin": true}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: rootProto }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const rootConstructor = JSON.parse('{"constructor": 123}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: rootConstructor }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const rootPrototype = JSON.parse('{"prototype": "danger"}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: rootPrototype }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects __proto__ in a nested object with payload:unsafe_key', () => {
      const nestedProto1 = JSON.parse('{"outer": {"__proto__": {"admin": true}}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: nestedProto1 }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const nestedProto2 = JSON.parse('{"a": {"b": {"c": {"__proto__": 42}}}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: nestedProto2 }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects constructor in an object inside an array with payload:unsafe_key', () => {
      const arrayConstructor = JSON.parse('{"list": [{"constructor": 1}]}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: arrayConstructor }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const complexArrayConstructor = JSON.parse(
        '{"items": [1, "two", null, {"nested": {"constructor": "exploit"}}]}',
      );
      assertValidationError(
        validatePromoteRequest(
          { ...baseRequest(), payload: complexArrayConstructor },
          defaultAllowed,
        ),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const matrixConstructor = JSON.parse('{"matrix": [[{"constructor": 999}]]}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: matrixConstructor }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects prototype at the third level of nesting with payload:unsafe_key', () => {
      const level3Prototype = JSON.parse('{"level1": {"level2": {"prototype": true}}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: level3Prototype }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );

      const level4Prototype = JSON.parse(
        '{"l1": {"l2": {"l3": {"prototype": { "polluted": true }}}}}',
      );
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: level4Prototype }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects unsafe keys inside array of objects with prototype with payload:unsafe_key', () => {
      const arrayPrototype = JSON.parse('{"arr": [{"prototype": {}}]}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: arrayPrototype }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects constructor in nested object with payload:unsafe_key', () => {
      const nestedConstructor = JSON.parse('{"data": {"meta": {"constructor": "bad"}}}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: nestedConstructor }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('rejects __proto__ in an object inside an array with payload:unsafe_key', () => {
      const arrayProto = JSON.parse('{"records": [{"__proto__": {"injected": 1}}]}');
      assertValidationError(
        validatePromoteRequest({ ...baseRequest(), payload: arrayProto }, defaultAllowed),
        { field: 'payload', reason: 'unsafe_key' },
      );
    });

    it('accepts normal deeply nested payload without unsafe keys and preserves all fields', () => {
      const safeNestedPayload = {
        profile: {
          name: 'Alice',
          settings: {
            theme: 'dark',
            notifications: {
              email: true,
              sms: false,
              channels: ['email', 'slack'],
            },
          },
        },
        records: [
          { id: 1, comment: 'hello', tags: ['a', 'b'] },
          { id: 2, meta: { active: true, count: 0, flags: [true, false] } },
        ],
        primitives: {
          str: 'val',
          num: 12345,
          bool: true,
          nil: null,
          emptyObj: {},
          emptyArr: [],
        },
      };

      const res = validatePromoteRequest(
        { ...baseRequest(), payload: safeNestedPayload },
        defaultAllowed,
      );
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.payload).toEqual(safeNestedPayload);
        expect(Object.isFrozen(res.value.payload)).toBe(true);
        const p = res.value.payload as typeof safeNestedPayload;
        expect(Object.isFrozen(p.profile)).toBe(true);
        expect(Object.isFrozen(p.profile.settings)).toBe(true);
        expect(Object.isFrozen(p.profile.settings.notifications)).toBe(true);
        expect(Object.isFrozen(p.records)).toBe(true);
        expect(Object.isFrozen(p.records[0])).toBe(true);
      }
    });

    it('rejects circular references without hanging or stack overflow (field: payload)', () => {
      function assertCycleRejection(cyclicPayload: Record<string, unknown>): void {
        const res = validatePromoteRequest(
          { ...baseRequest(), payload: cyclicPayload },
          defaultAllowed,
        );
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(resultErrorIsValidationError(res.error)).toBe(true);
          const { field, reason } = getFieldAndReason(res.error);
          expect(field).toBe('payload');
          expect(typeof reason).toBe('string');
          expect((reason as string).length).toBeGreaterThan(0);
          if (res.error.details) {
            const keys = Object.keys(res.error.details).sort();
            expect(keys).toEqual(['field', 'reason']);
          }
        }
      }

      function resultErrorIsValidationError(err: ValidationError): boolean {
        return err instanceof ValidationError && err.code === 'VALIDATION_ERROR';
      }

      // Direct self-reference
      const selfRef: Record<string, unknown> = { key: 'value' };
      selfRef.self = selfRef;
      assertCycleRejection(selfRef);

      // Mutual reference
      const objA: Record<string, unknown> = { name: 'A' };
      const objB: Record<string, unknown> = { name: 'B' };
      objA.b = objB;
      objB.a = objA;
      assertCycleRejection(objA);

      // Cycle inside array
      const arr: unknown[] = [];
      arr.push(arr);
      const arrRef = { list: arr };
      assertCycleRejection(arrRef);

      // Deeply nested cycle
      const deepRoot: Record<string, unknown> = { sub: { inner: {} } };
      (deepRoot.sub as Record<string, unknown>).inner = deepRoot;
      assertCycleRejection(deepRoot);
    });

    it('error details for unsafe keys do not leak path or values (Req 5)', () => {
      const nestedProto = JSON.parse('{"deep": {"path": {"to": {"__proto__": "sensitive_value"}}}}');
      const res = validatePromoteRequest(
        { ...baseRequest(), payload: nestedProto },
        defaultAllowed,
      );
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details).toEqual({
          field: 'payload',
          reason: 'unsafe_key',
        });
        expect(res.error.message).not.toContain('sensitive_value');
        expect(res.error.message).not.toContain('deep.path');
      }
    });
  });
});

