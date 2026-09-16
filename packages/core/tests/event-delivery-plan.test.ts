import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  planEventDelivery,
  createDomainEvent,
  generateUlid,
  nowUtc,
  isOk,
  isErr,
  ValidationError,
  type DomainEvent,
} from '../src/index';
import * as Outbox from '../src/outbox';

function makeValidDomainEvent(overrides: Partial<{
  id: string;
  type: string;
  tenantId: string;
}> = {}): DomainEvent {
  const res = createDomainEvent({
    id: overrides.id ?? generateUlid(),
    type: overrides.type ?? 'commerce.order.placed',
    tenantId: overrides.tenantId ?? generateUlid(),
    actorId: generateUlid(),
    occurredAt: nowUtc(),
    requestId: 'req_delivery_plan_test',
    schemaVersion: 1,
    payload: { sample: 'data' },
  });
  if (!res.ok) {
    throw new Error(`Failed to build sample DomainEvent: ${JSON.stringify(res.error)}`);
  }
  return res.value;
}

describe('planEventDelivery', () => {
  describe('happy paths', () => {
    it('creates a delivery record for a single consumer', () => {
      const event = makeValidDomainEvent();
      const expectedId = generateUlid();
      const idFactory = () => expectedId;

      const res = planEventDelivery(event, ['order-notifications'], idFactory);

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok result, got error: ${JSON.stringify(res.error)}`);
      }

      expect(res.value).toHaveLength(1);
      const record = res.value[0];
      expect(record).toBeDefined();
      if (!record) {
        throw new Error('Record should be defined');
      }
      expect(record.id).toBe(expectedId);
      expect(record.eventId).toBe(event.id);
      expect(record.state).toBe('pending');
      expect(record.attemptCount).toBe(0);
      expect(record.partitionKey).toContain(event.tenantId);
      expect(record.partitionKey).toContain('order-notifications');
    });

    it('creates multiple records preserving exact consumer order with distinct partition keys', () => {
      const event = makeValidDomainEvent();
      const consumers = ['consumer-zeta', 'consumer-alpha', 'consumer-beta'];
      const generatedIds = [generateUlid(), generateUlid(), generateUlid()];
      let idIndex = 0;
      const idFactory = () => {
        const id = generatedIds[idIndex];
        idIndex += 1;
        if (!id) {
          throw new Error('Unexpected extra call to idFactory');
        }
        return id;
      };

      const res = planEventDelivery(event, consumers, idFactory);

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok result, got error: ${JSON.stringify(res.error)}`);
      }

      expect(res.value).toHaveLength(3);
      expect(idIndex).toBe(3);

      const [first, second, third] = res.value;
      if (!first || !second || !third) {
        throw new Error('Expected 3 records');
      }

      // Exact order preservation
      expect(first.id).toBe(generatedIds[0]);
      expect(second.id).toBe(generatedIds[1]);
      expect(third.id).toBe(generatedIds[2]);

      // All records reference the same event
      expect(first.eventId).toBe(event.id);
      expect(second.eventId).toBe(event.id);
      expect(third.eventId).toBe(event.id);

      // Partition keys must be distinct between consumers
      expect(first.partitionKey).not.toBe(second.partitionKey);
      expect(first.partitionKey).not.toBe(third.partitionKey);
      expect(second.partitionKey).not.toBe(third.partitionKey);
      const distinctKeys = new Set(res.value.map((r) => r.partitionKey));
      expect(distinctKeys.size).toBe(3);

      // Partition keys must reflect tenant and consumer
      expect(first.partitionKey).toContain(event.tenantId);
      expect(first.partitionKey).toContain('consumer-zeta');
      expect(second.partitionKey).toContain(event.tenantId);
      expect(second.partitionKey).toContain('consumer-alpha');
      expect(third.partitionKey).toContain(event.tenantId);
      expect(third.partitionKey).toContain('consumer-beta');
    });

    it('returns frozen empty array when consumer list is empty without invoking idFactory', () => {
      const event = makeValidDomainEvent();
      let factoryCalled = false;
      const idFactory = () => {
        factoryCalled = true;
        return generateUlid();
      };

      const res = planEventDelivery(event, [], idFactory);

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok result, got error: ${JSON.stringify(res.error)}`);
      }

      expect(res.value).toEqual([]);
      expect(Object.isFrozen(res.value)).toBe(true);
      expect(factoryCalled).toBe(false);
    });

    it('returns a frozen array of delivery records', () => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, ['auditor'], () => generateUlid());

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok result, got error: ${JSON.stringify(res.error)}`);
      }

      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('accepts a plain object with minimal required event fields', () => {
      const plainEvent = {
        id: generateUlid(),
        type: 'billing.invoice.generated',
        tenantId: generateUlid(),
      };
      const recordId = generateUlid();

      const res = planEventDelivery(plainEvent, ['invoice-mailer'], () => recordId);

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok result, got error: ${JSON.stringify(res.error)}`);
      }

      expect(res.value).toHaveLength(1);
      const record = res.value[0];
      if (!record) {
        throw new Error('Record should be defined');
      }
      expect(record.id).toBe(recordId);
      expect(record.eventId).toBe(plainEvent.id);
      expect(record.partitionKey).toContain(plainEvent.tenantId);
      expect(record.partitionKey).toContain('invoice-mailer');
    });
  });

  describe('event validation', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['number', 42],
      ['string', 'not-an-event'],
      ['boolean', true],
      ['array', []],
      ['function', () => ({})],
    ])('rejects non-object event (%s) with invalid_type', (_, badEvent) => {
      const res = planEventDelivery(badEvent, ['consumer-1'], () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'event', reason: 'invalid_type' });
    });

    it.each([
      ['empty object', {}],
      ['missing type and tenantId', { id: generateUlid() }],
      ['missing tenantId', { id: generateUlid(), type: 'some.event' }],
      ['missing type', { id: generateUlid(), tenantId: generateUlid() }],
      ['missing id', { type: 'some.event', tenantId: generateUlid() }],
      ['empty type string', { id: generateUlid(), type: '', tenantId: generateUlid() }],
      ['empty tenantId string', { id: generateUlid(), type: 'some.event', tenantId: '' }],
      ['whitespace type string', { id: generateUlid(), type: '   ', tenantId: generateUlid() }],
      ['whitespace tenantId string', { id: generateUlid(), type: 'some.event', tenantId: '   ' }],
      ['non-string type', { id: generateUlid(), type: 123, tenantId: generateUlid() }],
      ['non-string tenantId', { id: generateUlid(), type: 'some.event', tenantId: 456 }],
    ])('rejects malformed event envelope (%s) with invalid_type', (_, badEvent) => {
      const res = planEventDelivery(badEvent, ['consumer-1'], () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'event', reason: 'invalid_type' });
    });

    it.each([
      ['arbitrary non-ulid text', 'not-a-ulid'],
      ['short string', '01ABC'],
      ['empty id', ''],
      ['numeric string', '1234567890'],
      ['invalid ulid characters', '01ARZ3NDEKTSV4RRFFQ69G5FA!'],
      ['too long ulid', '01ARZ3NDEKTSV4RRFFQ69G5FAVEXTRA'],
    ])('rejects non-ulid event id (%s) with invalid_ulid', (_, badId) => {
      const badEvent = {
        id: badId,
        type: 'some.event',
        tenantId: generateUlid(),
      };

      const res = planEventDelivery(badEvent, ['consumer-1'], () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'event.id', reason: 'invalid_ulid' });
    });
  });

  describe('consumers validation', () => {
    it.each([
      ['null', null],
      ['undefined', undefined],
      ['single string instead of array', 'consumer-single'],
      ['number', 123],
      ['boolean', true],
      ['object', { consumer: 'one' }],
    ])('rejects non-array consumers (%s) with invalid_type', (_, badConsumers) => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, badConsumers, () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'consumers', reason: 'invalid_type' });
    });

    it.each([
      ['number inside array', [123]],
      ['null inside array', [null]],
      ['undefined inside array', [undefined]],
      ['boolean inside array', [true]],
      ['object inside array', [{ name: 'consumer' }]],
      ['empty string', ['']],
      ['whitespace only string', ['   ']],
      ['second element empty string', ['valid-consumer', '']],
      ['middle element non-string', ['valid-1', 42, 'valid-2']],
    ])('rejects invalid consumer element (%s) with invalid_consumer', (_, badConsumers) => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, badConsumers, () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'consumers', reason: 'invalid_consumer' });
    });

    it.each([
      ['consecutive duplicate', ['billing', 'billing']],
      ['duplicate at ends', ['consumer-a', 'consumer-b', 'consumer-a']],
      ['duplicate in longer list', ['svc-1', 'svc-2', 'svc-3', 'svc-2']],
      ['all identical', ['same', 'same', 'same']],
    ])('rejects duplicate consumer (%s) with duplicate_consumer', (_, duplicateConsumers) => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, duplicateConsumers, () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'consumers', reason: 'duplicate_consumer' });
    });
  });

  describe('idFactory validation', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([
      ['null', null],
      ['undefined', undefined],
      ['number', 123],
      ['string', 'not-a-function'],
      ['boolean', true],
      ['object', {}],
      ['array', []],
    ])('rejects non-function idFactory (%s) with invalid_type', (_, badFactory) => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, ['consumer-1'], badFactory as unknown as () => string);

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'idFactory', reason: 'invalid_type' });
    });

    it('rejects non-function idFactory even when consumers list is empty', () => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, [], null as unknown as () => string);

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'idFactory', reason: 'invalid_type' });
    });

    it.each([
      ['non-ulid string', 'not-a-valid-ulid'],
      ['empty string', ''],
      ['short string', '123'],
      ['invalid ulid chars', '01ARZ3NDEKTSV4RRFFQ69G5FA!'],
      ['non-string null', null as unknown as string],
      ['non-string number', 12345 as unknown as string],
      ['non-string object', {} as unknown as string],
    ])('rejects invalid ulid generated by idFactory (%s) with invalid_ulid without calling createDeliveryRecord', (_, badId) => {
      const event = makeValidDomainEvent();
      const createSpy = vi.spyOn(Outbox, 'createDeliveryRecord');
      let calls = 0;
      const idFactory = () => {
        calls += 1;
        return badId;
      };

      const res = planEventDelivery(event, ['consumer-1', 'consumer-2'], idFactory);

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_ulid' });
      expect(calls).toBe(1);
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('rejects with invalid_ulid when idFactory throws an exception without calling createDeliveryRecord', () => {
      const event = makeValidDomainEvent();
      const createSpy = vi.spyOn(Outbox, 'createDeliveryRecord');
      const idFactory = () => {
        throw new Error('Factory failure');
      };

      const res = planEventDelivery(event, ['consumer-1', 'consumer-2'], idFactory);

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_ulid' });
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('rejects with invalid_ulid when idFactory fails on subsequent consumer and stops before creating next record', () => {
      const event = makeValidDomainEvent();
      const createSpy = vi.spyOn(Outbox, 'createDeliveryRecord');
      let call = 0;
      const idFactory = () => {
        call += 1;
        return call === 1 ? generateUlid() : 'bad-second-id';
      };

      const res = planEventDelivery(event, ['consumer-first', 'consumer-second', 'consumer-third'], idFactory);

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_ulid' });
      expect(call).toBe(2);
      expect(createSpy).toHaveBeenCalledTimes(1);
    });

    it('distinguishes planEventDelivery validation by ensuring createDeliveryRecord is never reached on invalid id', () => {
      const event = makeValidDomainEvent();
      const createSpy = vi.spyOn(Outbox, 'createDeliveryRecord').mockImplementation(() => {
        throw new Error('createDeliveryRecord must not be reached when idFactory produces an invalid ULID');
      });

      const res = planEventDelivery(event, ['consumer-1'], () => 'not-a-ulid');

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected planEventDelivery to return Err');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'id', reason: 'invalid_ulid' });
      expect(createSpy).not.toHaveBeenCalled();
    });
  });

  describe('acceptance invariants & mutation catching', () => {
    it('fails if all records receive the same partition key', () => {
      const event = makeValidDomainEvent();
      const consumers = ['service-payment', 'service-email', 'service-audit'];
      const res = planEventDelivery(event, consumers, () => generateUlid());

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok, got: ${JSON.stringify(res.error)}`);
      }

      const keys = res.value.map((r) => r.partitionKey);
      expect(new Set(keys).size).toBe(consumers.length);
      expect(keys[0]).not.toBe(keys[1]);
      expect(keys[1]).not.toBe(keys[2]);
      expect(keys[0]).not.toBe(keys[2]);
    });

    it('fails if consumers order in result does not match input order', () => {
      const event = makeValidDomainEvent();
      const consumers = ['zeta-svc', 'alpha-svc', 'gamma-svc'];
      const generatedIds = [generateUlid(), generateUlid(), generateUlid()];
      let idx = 0;
      const res = planEventDelivery(event, consumers, () => {
        const id = generatedIds[idx];
        idx += 1;
        return id ?? generateUlid();
      });

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok, got: ${JSON.stringify(res.error)}`);
      }

      expect(res.value[0]?.id).toBe(generatedIds[0]);
      expect(res.value[1]?.id).toBe(generatedIds[1]);
      expect(res.value[2]?.id).toBe(generatedIds[2]);

      expect(res.value[0]?.partitionKey).toContain('zeta-svc');
      expect(res.value[1]?.partitionKey).toContain('alpha-svc');
      expect(res.value[2]?.partitionKey).toContain('gamma-svc');
    });

    it('fails if duplicate consumer is accepted as success', () => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, ['dup-worker', 'dup-worker'], () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Expected Err result for duplicate consumer');
      }
      expect(res.error.details).toEqual({ field: 'consumers', reason: 'duplicate_consumer' });
    });

    it('fails if empty consumer list is treated as failure', () => {
      const event = makeValidDomainEvent();
      const res = planEventDelivery(event, [], () => generateUlid());

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error('Empty consumers list must succeed with empty array');
      }
      expect(res.value).toEqual([]);
    });

    it('fails if invalid event envelope is accepted as success', () => {
      const res = planEventDelivery({ invalid: true }, ['worker'], () => generateUlid());

      expect(isErr(res)).toBe(true);
      if (res.ok) {
        throw new Error('Invalid event envelope must be rejected');
      }
      expect(res.error.details).toEqual({ field: 'event', reason: 'invalid_type' });
    });

    it('fails if eventId in delivery record diverges from event.id', () => {
      const customEventId = generateUlid();
      const event = makeValidDomainEvent({ id: customEventId });
      const res = planEventDelivery(event, ['downstream-listener'], () => generateUlid());

      expect(isOk(res)).toBe(true);
      if (!res.ok) {
        throw new Error(`Expected ok, got: ${JSON.stringify(res.error)}`);
      }

      expect(res.value[0]?.eventId).toBe(customEventId);
      expect(res.value[0]?.eventId).toBe(event.id);
    });
  });
});
