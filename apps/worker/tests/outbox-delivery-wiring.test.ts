import { describe, it, expect, vi } from 'vitest';
import {
  isOk,
  isErr,
  ValidationError,
  computeRetryDelayMs,
  type Result,
  type RetryPolicy,
} from '@krona/core';
import {
  dispatchOutboxPass,
  type OutboxDbClient,
  type OutboxDeliveryHandler,
  type OutboxDispatcherOptions,
  type OutboxPassSummary,
  type ModuleAddressResolver,
} from '../src/index.js';

describe('FND-WRK-10 — подключение сетевой доставки к обходу очереди', () => {
  // ---------------------------------------------------------------------------
  // Вспомогательные средства
  // ---------------------------------------------------------------------------

  interface MockQueryCall {
    readonly sql: string;
    readonly params?: readonly unknown[];
  }

  class MockOutboxDb implements OutboxDbClient {
    public queries: MockQueryCall[] = [];
    public rowsToClaim: Record<string, unknown>[] = [];
    public updateCalls: MockQueryCall[] = [];

    async query<Row extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
      const call: MockQueryCall = { sql, params: params ? [...params] : undefined };
      this.queries.push(call);

      if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
        return {
          rows: this.rowsToClaim as unknown as readonly Row[],
          rowCount: this.rowsToClaim.length,
        };
      }

      if (/UPDATE\b/i.test(sql) && /"?outbox"?/i.test(sql)) {
        this.updateCalls.push(call);
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    }
  }

  const EVENT_ID = '01J80000000000000000000001';
  const TENANT_ID = 'tenant-wiring-01';
  const FIXED_NOW_MS = 1_700_000_000_000;

  function makeSampleOutboxRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
    return {
      id: EVENT_ID,
      tenant_id: TENANT_ID,
      event_type: 'staff.employee.created',
      payload: { employeeId: 'emp-101' },
      idempotency_key: 'idem_wiring_001',
      partition_key: `${TENANT_ID}:emp-101`,
      state: 'pending',
      attempt_count: 0,
      next_attempt_at: null,
      last_error_kind: null,
      created_at: '2026-09-18T10:00:00.000Z',
      updated_at: '2026-09-18T10:00:00.000Z',
      ...overrides,
    };
  }

  function makeMockResponse(status: number): Response {
    return {
      status,
      ok: status >= 200 && status <= 299,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: async () => '{}',
      json: async () => ({}),
      body: {
        cancel: vi.fn().mockResolvedValue(undefined),
      } as unknown as ReadableStream<Uint8Array>,
    } as unknown as Response;
  }

  function unwrapOk(result: Result<OutboxPassSummary, ValidationError>): OutboxPassSummary {
    if (!isOk(result)) {
      throw new Error(`Ожидался Ok, получен Err: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function unwrapErr(result: Result<OutboxPassSummary, ValidationError>): ValidationError {
    if (isOk(result)) {
      throw new Error(`Ожидался Err, получен Ok: ${JSON.stringify(result.value)}`);
    }
    return result.error;
  }

  function errorDetails(error: ValidationError): Record<string, unknown> {
    return (error.details ?? error) as Record<string, unknown>;
  }

  // ---------------------------------------------------------------------------
  // 1. Событие уходит по адресу, который вернул решатель
  // ---------------------------------------------------------------------------

  it('1. с заданным resolver событие уходит ровно по адресу решателя', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];

    const resolvedAddress = 'http://staff-module.internal:8080';
    const resolver = vi.fn().mockReturnValue({ state: 'enabled', address: resolvedAddress });
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver,
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(summary.claimedCount).toBe(1);

    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver).toHaveBeenCalledWith('krona-staff');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [requestedUrl, requestInit] = mockFetch.mock.calls[0] as [unknown, RequestInit | undefined];
    expect(requestedUrl).toBe(resolvedAddress);
    expect(requestInit?.method).toBe('POST');

    const sentBody = JSON.parse(requestInit?.body as string) as Record<string, unknown>;
    expect(sentBody.id).toBe(EVENT_ID);
    expect(sentBody.tenant_id).toBe(TENANT_ID);
    expect(sentBody.idempotency_key).toBe('idem_wiring_001');
  });

  // ---------------------------------------------------------------------------
  // 2. Без resolver и без deliver обход ничего не отправляет и не падает
  // ---------------------------------------------------------------------------

  it('2. без resolver и без deliver обход ничего не отправляет и не падает', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    let thrown: unknown = null;
    let res: Result<OutboxPassSummary, ValidationError> | undefined;
    try {
      res = await dispatchOutboxPass({
        db,
        tenantId: TENANT_ID,
        fetch: mockFetch,
        nowMs: FIXED_NOW_MS,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeNull();
    expect(res).toBeDefined();
    expect(isErr(res!)).toBe(true);
    const error = unwrapErr(res!);
    expect(error).toBeInstanceOf(ValidationError);
    expect(errorDetails(error).field).toBe('deliver');

    expect(mockFetch).not.toHaveBeenCalled();
    expect(db.updateCalls.length).toBe(0);
    expect(db.queries.length).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // 3. Успех доставки помечает событие доставленным
  // ---------------------------------------------------------------------------

  it('3. успех доставки помечает событие доставленным', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: () => ({ state: 'enabled', address: 'http://staff-module.internal:8080' }),
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(1);
    expect(summary.delayedCount).toBe(0);
    expect(summary.poisonedCount).toBe(0);
    expect(summary.records.length).toBe(1);
    expect(summary.records[0]).toEqual({
      id: EVENT_ID,
      partitionKey: `${TENANT_ID}:emp-101`,
      previousState: 'pending',
      newState: 'delivered',
      attemptCount: 1,
      nextAttemptAtMs: null,
      lastErrorKind: null,
    });

    const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
    expect(deliveredUpdate).toBeDefined();
    expect(deliveredUpdate?.params).toContain(EVENT_ID);
    expect(deliveredUpdate?.params).toContain(TENANT_ID);
  });

  // ---------------------------------------------------------------------------
  // 4. Временный отказ: счётчик вырос, назначена следующая попытка, событие в очереди
  // ---------------------------------------------------------------------------

  it('4. временный отказ: счётчик попыток вырос, назначена следующая попытка, событие осталось в очереди', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow({ attempt_count: 0 })];
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(503));

    const policy: RetryPolicy = {
      baseDelayMs: 2_000,
      maxDelayMs: 30_000,
      maxAttempts: 5,
      jitterFraction: 0.2,
    };
    const fixedRandomValue = 0.5;
    const expectedDelayRes = computeRetryDelayMs(policy, 1, fixedRandomValue);
    expect(isOk(expectedDelayRes)).toBe(true);
    if (!isOk(expectedDelayRes)) {
      throw new Error('Ядро не вернуло задержку повтора');
    }
    const expectedNextAttemptMs = FIXED_NOW_MS + expectedDelayRes.value;

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: () => ({ state: 'enabled', address: 'http://staff-module.internal:8080' }),
      fetch: mockFetch,
      moduleId: 'krona-staff',
      retryPolicy: policy,
      nowMs: FIXED_NOW_MS,
      random: () => fixedRandomValue,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(0);
    expect(summary.delayedCount).toBe(1);
    expect(summary.poisonedCount).toBe(0);
    expect(summary.records.length).toBe(1);

    const record = summary.records[0];
    expect(record?.newState).toBe('delayed');
    expect(record?.attemptCount).toBe(1);
    expect(record?.lastErrorKind).toBe('transient');
    expect(record?.nextAttemptAtMs).toBe(expectedNextAttemptMs);

    const delayedUpdate = db.updateCalls.find((call) => call.params?.includes('delayed'));
    expect(delayedUpdate).toBeDefined();
    expect(delayedUpdate?.params).toContain('transient');
    expect(delayedUpdate?.params).toContain(new Date(expectedNextAttemptMs).toISOString());
    expect(delayedUpdate?.params).toContain(1);

    const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
    expect(deliveredUpdate).toBeUndefined();
    const poisonedUpdate = db.updateCalls.find((call) => call.params?.includes('poisoned'));
    expect(poisonedUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 5. Окончательный отказ: повторов нет, событие помечено неудавшимся
  // ---------------------------------------------------------------------------

  it('5. окончательный отказ: повторов нет, событие помечено неудавшимся', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow({ attempt_count: 0 })];
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(404));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: () => ({ state: 'enabled', address: 'http://staff-module.internal:8080' }),
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
      random: () => 0,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(0);
    expect(summary.delayedCount).toBe(0);
    expect(summary.poisonedCount).toBe(1);
    expect(summary.records.length).toBe(1);

    const record = summary.records[0];
    expect(record?.newState).toBe('poisoned');
    expect(record?.attemptCount).toBe(1);
    expect(record?.lastErrorKind).toBe('permanent');
    expect(record?.nextAttemptAtMs).toBeNull();

    const poisonedUpdate = db.updateCalls.find((call) => call.params?.includes('poisoned'));
    expect(poisonedUpdate).toBeDefined();
    expect(poisonedUpdate?.params).toContain('permanent');
    expect(poisonedUpdate?.params).toContain(null);

    const delayedUpdate = db.updateCalls.find((call) => call.params?.includes('delayed'));
    expect(delayedUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 6. Решатель вернул пусто — сетевого запроса нет, событие не доставлено
  // ---------------------------------------------------------------------------

  it('6. решатель вернул пусто — сетевого запроса нет, событие не считается доставленным', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const resolver = vi.fn().mockReturnValue({ state: 'not_installed' });
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver,
      fetch: mockFetch,
      moduleId: 'unknown-module',
      nowMs: FIXED_NOW_MS,
      random: () => 0,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(resolver).toHaveBeenCalledWith('unknown-module');
    expect(mockFetch).not.toHaveBeenCalled();

    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(0);
    expect(summary.records.length).toBe(1);
    expect(summary.records[0]?.newState).not.toBe('delivered');

    const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
    expect(deliveredUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 7. resolver и deliver одновременно — настройки должны быть отвергнуты
  // ---------------------------------------------------------------------------

  it('7. заданы и resolver, и deliver — настройки отвергаются: один способ доставки, а не два', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const resolver = vi.fn().mockReturnValue({ state: 'enabled', address: 'http://staff-module.internal:8080' });
    const deliver = vi.fn().mockResolvedValue({ success: true });
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver,
      deliver,
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
    });

    expect(isErr(res)).toBe(true);
    const error = unwrapErr(res);
    expect(error).toBeInstanceOf(ValidationError);

    expect(resolver).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(db.updateCalls.length).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // 8. resolver задан не средством — отказ с полем resolver
  // ---------------------------------------------------------------------------

  it('8. resolver задан не средством — отказ с полем resolver', async () => {
    const badResolvers: unknown[] = [
      { resolve: () => 'http://svc:1' },
      'http://svc:1',
      42,
      true,
      [],
      null,
    ];

    for (const badResolver of badResolvers) {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow()];
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

      const res = await dispatchOutboxPass({
        db,
        tenantId: TENANT_ID,
        resolver: badResolver as unknown as ModuleAddressResolver,
        fetch: mockFetch,
        nowMs: FIXED_NOW_MS,
      } as OutboxDispatcherOptions);

      expect(isErr(res)).toBe(true);
      const error = unwrapErr(res);
      expect(error).toBeInstanceOf(ValidationError);
      expect(errorDetails(error).field).toBe('resolver');
      expect(errorDetails(error).reason).toBe('invalid_type');
      expect(mockFetch).not.toHaveBeenCalled();
      expect(db.queries.length).toBe(0);
    }
  });

  it('8а. неверный resolver отвергается полем resolver даже при заданном deliver', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const deliver: OutboxDeliveryHandler = vi.fn().mockResolvedValue({ success: true });

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: { resolveAddress: () => 'http://svc:1' } as unknown as ModuleAddressResolver,
      deliver,
      nowMs: FIXED_NOW_MS,
    });

    expect(isErr(res)).toBe(true);
    const error = unwrapErr(res);
    expect(error).toBeInstanceOf(ValidationError);
    expect(errorDetails(error).field).toBe('resolver');
    expect(deliver).not.toHaveBeenCalled();
    expect(db.queries.length).toBe(0);
  });

  // ---------------------------------------------------------------------------
  // 9. Выключенный модуль (disabled) даёт временный отказ: событие отложено на повтор
  // ---------------------------------------------------------------------------

  it('9. выключенный модуль (state: disabled) даёт временный отказ: событие отложено на повтор', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow({ attempt_count: 0 })];
    const resolver = vi.fn().mockReturnValue({ state: 'disabled' });
    const mockFetch = vi.fn();

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver,
      fetch: mockFetch,
      moduleId: 'disabled-module',
      nowMs: FIXED_NOW_MS,
      random: () => 0,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();

    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(0);
    expect(summary.delayedCount).toBe(1);
    expect(summary.poisonedCount).toBe(0);
    expect(summary.records.length).toBe(1);

    const record = summary.records[0];
    expect(record?.newState).toBe('delayed');
    expect(record?.attemptCount).toBe(1);
    expect(record?.lastErrorKind).toBe('transient');
    expect(record?.nextAttemptAtMs).not.toBeNull();

    const delayedUpdate = db.updateCalls.find((call) => call.params?.includes('delayed'));
    expect(delayedUpdate).toBeDefined();
    expect(delayedUpdate?.params).toContain('transient');
    expect(delayedUpdate?.params).toContain(1);

    const poisonedUpdate = db.updateCalls.find((call) => call.params?.includes('poisoned'));
    expect(poisonedUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 10. Неустановленный модуль (not_installed) даёт окончательный отказ: событие отравлено
  // ---------------------------------------------------------------------------

  it('10. неустановленный модуль (state: not_installed) даёт окончательный отказ: повторов нет', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow({ attempt_count: 0 })];
    const resolver = vi.fn().mockReturnValue({ state: 'not_installed' });
    const mockFetch = vi.fn();

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver,
      fetch: mockFetch,
      moduleId: 'missing-module',
      nowMs: FIXED_NOW_MS,
      random: () => 0,
    });

    expect(isOk(res)).toBe(true);
    const summary = unwrapOk(res);
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();

    expect(summary.claimedCount).toBe(1);
    expect(summary.deliveredCount).toBe(0);
    expect(summary.delayedCount).toBe(0);
    expect(summary.poisonedCount).toBe(1);
    expect(summary.records.length).toBe(1);

    const record = summary.records[0];
    expect(record?.newState).toBe('poisoned');
    expect(record?.attemptCount).toBe(1);
    expect(record?.lastErrorKind).toBe('permanent');
    expect(record?.nextAttemptAtMs).toBeNull();

    const poisonedUpdate = db.updateCalls.find((call) => call.params?.includes('poisoned'));
    expect(poisonedUpdate).toBeDefined();
    expect(poisonedUpdate?.params).toContain('permanent');
    expect(poisonedUpdate?.params).toContain(1);

    const delayedUpdate = db.updateCalls.find((call) => call.params?.includes('delayed'));
    expect(delayedUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 11. Голая строка от решателя отвергается — отказ ValidationError с полем resolver
  // ---------------------------------------------------------------------------

  it('11. голая строка от решателя отвергается — отказ ValidationError с полем resolver', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const resolver = vi.fn().mockReturnValue('http://staff-module.internal:8080');
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: resolver as unknown as ModuleAddressResolver,
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
    });

    expect(isErr(res)).toBe(true);
    const error = unwrapErr(res);
    expect(error).toBeInstanceOf(ValidationError);
    expect(errorDetails(error).field).toBe('resolver');
    expect(mockFetch).not.toHaveBeenCalled();
    const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
    expect(deliveredUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 12. Второе имя поля адреса (url) отвергается — отказ ValidationError с полем resolver
  // ---------------------------------------------------------------------------

  it('12. второе имя поля адреса (url) отвергается — отказ ValidationError с полем resolver', async () => {
    const db = new MockOutboxDb();
    db.rowsToClaim = [makeSampleOutboxRow()];
    const resolver = vi.fn().mockReturnValue({ state: 'enabled', url: 'http://staff-module.internal:8080' });
    const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

    const res = await dispatchOutboxPass({
      db,
      tenantId: TENANT_ID,
      resolver: resolver as unknown as ModuleAddressResolver,
      fetch: mockFetch,
      moduleId: 'krona-staff',
      nowMs: FIXED_NOW_MS,
    });

    expect(isErr(res)).toBe(true);
    const error = unwrapErr(res);
    expect(error).toBeInstanceOf(ValidationError);
    expect(errorDetails(error).field).toBe('resolver');
    expect(mockFetch).not.toHaveBeenCalled();
    const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
    expect(deliveredUpdate).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // 13. Ответ неизвестного вида отвергается отказом ValidationError с полем resolver
  // ---------------------------------------------------------------------------

  it('13. ответ неизвестного вида отвергается отказом ValidationError с полем resolver', async () => {
    const invalidResponses: unknown[] = [
      { state: 'other' },
      { state: 'enabled' },
      { address: 'http://svc:1' },
      ['http://svc:1'],
      42,
      true,
      null,
      undefined,
    ];

    for (const invalidResponse of invalidResponses) {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow()];
      const resolver = vi.fn().mockReturnValue(invalidResponse);
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse(200));

      const res = await dispatchOutboxPass({
        db,
        tenantId: TENANT_ID,
        resolver: resolver as unknown as ModuleAddressResolver,
        fetch: mockFetch,
        moduleId: 'krona-staff',
        nowMs: FIXED_NOW_MS,
      });

      expect(isErr(res)).toBe(true);
      const error = unwrapErr(res);
      expect(error).toBeInstanceOf(ValidationError);
      expect(errorDetails(error).field).toBe('resolver');
      expect(mockFetch).not.toHaveBeenCalled();
      const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
      expect(deliveredUpdate).toBeUndefined();
    }
  });
});
