import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DeliveryErrorKind } from '@krona/core';
import {
  deliverHttpEvent,
  createHttpDeliveryHandler,
  type OutboxDispatchedEvent,
  type OutboxDeliveryResult,
  type HttpDeliveryOptions,
  type ModuleAddressResolver,
} from '../src/index.js';
import {
  deliverHttpEvent as deliverHttpEventDirect,
  createHttpDeliveryHandler as createHttpDeliveryHandlerDirect,
} from '../src/http-delivery.js';

describe('FND-WRK-8 — HTTP Delivery to Module', () => {
  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function makeDispatchedEvent(
    overrides: Partial<OutboxDispatchedEvent> = {},
  ): OutboxDispatchedEvent {
    return {
      id: 'evt-test-001',
      tenant_id: 'tenant-alpha',
      event_type: 'staff.employee.created',
      payload: { employeeId: 'emp-101', role: 'engineer', department: 'R&D' },
      idempotency_key: 'idem-key-evt-001',
      ...overrides,
    };
  }

  function extractHeader(
    headers: HeadersInit | undefined,
    name: string,
  ): string | undefined {
    if (!headers) return undefined;
    if (headers instanceof Headers) {
      return headers.get(name) ?? undefined;
    }
    if (Array.isArray(headers)) {
      const found = headers.find(([k]) => k.toLowerCase() === name.toLowerCase());
      return found ? found[1] : undefined;
    }
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === name.toLowerCase()) {
        return String(value);
      }
    }
    return undefined;
  }

  function makeMockResponse(options: {
    status: number;
    bodyText?: string;
    headers?: Record<string, string>;
  }): Response {
    const { status, bodyText = '{"status":"ok"}', headers = {} } = options;
    const isSuccess = status >= 200 && status <= 299;
    return {
      status,
      ok: isSuccess,
      headers: new Headers({
        'content-type': 'application/json',
        ...headers,
      }),
      text: async () => bodyText,
      json: async () => JSON.parse(bodyText),
      body: {
        cancel: vi.fn().mockResolvedValue(undefined),
      } as unknown as ReadableStream<Uint8Array>,
    } as unknown as Response;
  }

  // ---------------------------------------------------------------------------
  // 1. Response status parsing (Requirements 8, 4)
  // ---------------------------------------------------------------------------

  describe('Response status classification (Requirement 8 & 4)', () => {
    it('returns success for 200 OK', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.ok).toBe(true);
      }
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('returns success for 201 Created and 204 No Content', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      for (const status of [201, 204]) {
        const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status }));
        const result = await deliverHttpEvent(event, {
          resolver,
          fetch: mockFetch,
        });

        expect(result.success).toBe(true);
        if (result.success) {
          expect(result.ok).toBe(true);
        }
      }
    });

    it('returns permanent failure for 400, 401, 403, 404, 422 (excluding 408, 429)', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const permanentStatuses = [400, 401, 403, 404, 422];

      for (const status of permanentStatuses) {
        const mockFetch = vi.fn().mockResolvedValue(
          makeMockResponse({
            status,
            bodyText: JSON.stringify({ error: `Failure code ${status}` }),
          }),
        );

        const result = await deliverHttpEvent(event, {
          resolver,
          fetch: mockFetch,
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.errorKind).toBe<DeliveryErrorKind>('permanent');
        }
      }
    });

    it('returns transient failure for 408 Request Timeout', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({ status: 408, bodyText: '{"error":"Request Timeout"}' }),
      );

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('returns transient failure for 429 Too Many Requests', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({ status: 429, bodyText: '{"error":"Too Many Requests"}' }),
      );

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('returns transient failure for 5xx server errors (500, 502, 503, 504)', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const transientStatuses = [500, 502, 503, 504];

      for (const status of transientStatuses) {
        const mockFetch = vi.fn().mockResolvedValue(
          makeMockResponse({
            status,
            bodyText: JSON.stringify({ error: `Server error ${status}` }),
          }),
        );

        const result = await deliverHttpEvent(event, {
          resolver,
          fetch: mockFetch,
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
        }
      }
    });

    it('returns transient failure when network connection breaks (fetch rejects)', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const mockFetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('returns transient failure when connection is refused (ECONNREFUSED)', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const mockFetch = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:4000'));

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Address resolution via resolver (Requirements 9, 2)
  // ---------------------------------------------------------------------------

  describe('Address resolution via resolver (Requirement 9 & 2)', () => {
    it('constructs request URL from resolver function return value', async () => {
      const event = makeDispatchedEvent({ event_type: 'krona-staff.sync' });
      let capturedUrl = '';
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        capturedUrl = url;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const resolver = vi.fn().mockReturnValue({ state: 'enabled', address: 'http://staff.internal.net:8080' });

      const result = await deliverHttpEvent(event, {
        moduleId: 'krona-staff',
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(true);
      expect(resolver).toHaveBeenCalledWith('krona-staff');
      expect(capturedUrl).toBe('http://staff.internal.net:8080');
    });

    it('resolves address using async resolver returning Promise', async () => {
      const event = makeDispatchedEvent();
      let capturedUrl = '';
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        capturedUrl = url;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const resolver = vi.fn().mockResolvedValue({ state: 'enabled', address: 'https://modules.cluster.local/staff' });

      const result = await deliverHttpEvent(event, {
        moduleId: 'staff',
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(true);
      expect(capturedUrl).toBe('https://modules.cluster.local/staff');
    });

    it('appends path or endpoint to resolved address correctly with slashes normalized', async () => {
      const event = makeDispatchedEvent();
      let capturedUrl = '';
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        capturedUrl = url;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const resolver = () => ({ state: 'enabled' as const, address: 'http://module-srv:5000/' });

      await deliverHttpEvent(event, {
        resolver,
        path: '/v1/events',
        fetch: mockFetch,
      });

      expect(capturedUrl).toBe('http://module-srv:5000/v1/events');

      await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://module-srv:5000' }),
        endpoint: 'events/inbox',
        fetch: mockFetch,
      });

      expect(capturedUrl).toBe('http://module-srv:5000/events/inbox');
    });

    it('fails without network call when resolver is an object', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));

      const resolverObj1 = {
        resolveAddress: vi.fn().mockResolvedValue('http://svc-by-method:3333'),
      };

      const res1 = await deliverHttpEvent(event, {
        moduleId: 'staff',
        resolver: resolverObj1 as unknown as ModuleAddressResolver,
        fetch: mockFetch,
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res1.success).toBe(false);

      const resolverObj2 = {
        get: vi.fn().mockReturnValue('http://svc-by-get:4444'),
      };

      const res2 = await deliverHttpEvent(event, {
        moduleId: 'staff',
        resolver: resolverObj2 as unknown as ModuleAddressResolver,
        fetch: mockFetch,
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res2.success).toBe(false);
    });

    it('fails without network call when module is unknown (resolver returns not_installed)', async () => {
      const event = makeDispatchedEvent({ event_type: 'unknown.module.event' });
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));
      const resolver = vi.fn().mockReturnValue({ state: 'not_installed' });

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(mockFetch).not.toHaveBeenCalled();
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('permanent');
      }
    });

    it('returns transient failure without network call when resolver returns disabled state', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));

      const resDisabled = await deliverHttpEvent(event, {
        moduleId: 'crm',
        resolver: () => ({ state: 'disabled' }),
        fetch: mockFetch,
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(resDisabled.success).toBe(false);
      if (!resDisabled.success) {
        expect(resDisabled.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('rejects with ValidationError when resolver returns null or empty string', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));

      await expect(
        deliverHttpEvent(event, {
          moduleId: 'crm',
          resolver: () => null as unknown as { state: 'not_installed' },
          fetch: mockFetch,
        }),
      ).rejects.toThrow();
      expect(mockFetch).not.toHaveBeenCalled();

      await expect(
        deliverHttpEvent(event, {
          moduleId: 'crm',
          resolver: () => '' as unknown as { state: 'not_installed' },
          fetch: mockFetch,
        }),
      ).rejects.toThrow();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('fails without network call when no resolver is provided in options', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));

      const result = await deliverHttpEvent(event, {
        fetch: mockFetch,
      });

      expect(mockFetch).not.toHaveBeenCalled();
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('permanent');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Idempotency key and request body (Requirements 10, 3, 6)
  // ---------------------------------------------------------------------------

  describe('Idempotency key and request payload (Requirement 10, 3 & 6)', () => {
    it('sends idempotency_key in Idempotency-Key header exactly matching event', async () => {
      const event = makeDispatchedEvent({
        idempotency_key: 'idemp-secret-token-789-xyz',
      });
      let capturedInit: RequestInit | undefined;

      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedInit = init;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const result = await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
      });

      expect(result.success).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(capturedInit).toBeDefined();

      const headerVal = extractHeader(capturedInit?.headers, 'Idempotency-Key');
      expect(headerVal).toBe('idemp-secret-token-789-xyz');
      expect(headerVal).toBe(event.idempotency_key);
    });

    it('sends Content-Type application/json header and preserves custom headers', async () => {
      const event = makeDispatchedEvent();
      let capturedInit: RequestInit | undefined;

      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedInit = init;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
        headers: {
          'X-Custom-Client': 'worker-outbox-v1',
          'X-Trace-Id': 'trace-999',
        },
      });

      const contentType = extractHeader(capturedInit?.headers, 'Content-Type');
      expect(contentType).toBe('application/json');

      const traceId = extractHeader(capturedInit?.headers, 'X-Trace-Id');
      expect(traceId).toBe('trace-999');

      const customClient = extractHeader(capturedInit?.headers, 'X-Custom-Client');
      expect(customClient).toBe('worker-outbox-v1');
    });

    it('sends event as JSON in request body as-is with all canonical single field names', async () => {
      const event = makeDispatchedEvent({
        id: 'evt-canon-1',
        tenant_id: 'tenant-42',
        event_type: 'staff.hire.completed',
        payload: { staffId: 'st-55', position: 'lead' },
        idempotency_key: 'idem-canon-1',
      });

      let capturedInit: RequestInit | undefined;
      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        capturedInit = init;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
      });

      expect(capturedInit?.method).toBe('POST');
      expect(capturedInit?.body).toBeDefined();

      const parsedBody = JSON.parse(capturedInit?.body as string) as Record<string, unknown>;
      expect(parsedBody.id).toBe('evt-canon-1');
      expect(parsedBody.tenant_id).toBe('tenant-42');
      expect(parsedBody.event_type).toBe('staff.hire.completed');
      expect(parsedBody.idempotency_key).toBe('idem-canon-1');
      expect(parsedBody.payload).toEqual({ staffId: 'st-55', position: 'lead' });

      // No duplicated/legacy aliases
      expect(parsedBody).not.toHaveProperty('tenantId');
      expect(parsedBody).not.toHaveProperty('eventType');
      expect(parsedBody).not.toHaveProperty('idempotencyKey');
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Timeout handling without crash (Requirements 11, 5)
  // ---------------------------------------------------------------------------

  describe('Timeout handling without crash (Requirement 11 & 5)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('returns transient failure and does NOT throw when request times out via AbortSignal', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          if (init?.signal) {
            init.signal.addEventListener('abort', () => {
              reject(new DOMException('The operation was aborted due to timeout', 'AbortError'));
            });
          }
        });
      });

      const deliveryPromise = deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
        timeoutMs: 100,
      });

      // Advance virtual timer past the timeoutMs
      await vi.advanceTimersByTimeAsync(150);

      const result = await deliveryPromise;
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('returns transient failure when mock fetch rejects with TimeoutError', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      const timeoutError = new Error('Request timed out after 5000ms');
      timeoutError.name = 'TimeoutError';
      const mockFetch = vi.fn().mockRejectedValue(timeoutError);

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });

    it('honors custom timeoutMs option', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      let abortTriggered = false;

      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          if (init?.signal) {
            init.signal.addEventListener('abort', () => {
              abortTriggered = true;
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }
        });
      });

      const promise = deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
        timeoutMs: 50,
      });

      await vi.advanceTimersByTimeAsync(30);
      expect(abortTriggered).toBe(false);

      await vi.advanceTimersByTimeAsync(30);
      expect(abortTriggered).toBe(true);

      const result = await promise;
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe<DeliveryErrorKind>('transient');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 5. Security of failure logging (Requirements 12, 7)
  // ---------------------------------------------------------------------------

  describe('Security: failure record contains no body or headers (Requirement 12 & 7)', () => {
    it('does not include response body or headers in returned error result on 404', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 404,
          bodyText: JSON.stringify({ secretToken: 'super-secret', internalCode: 'ERR_NOT_FOUND' }),
          headers: { 'x-auth-token': 'bearer-secret-token-value' },
        }),
      );

      const result = await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success && result.error) {
        const errObj = result.error as Record<string, unknown>;
        expect(errObj).not.toHaveProperty('body');
        expect(errObj).not.toHaveProperty('headers');
        expect(errObj).not.toHaveProperty('requestHeaders');
        expect(errObj).not.toHaveProperty('responseHeaders');
        expect(errObj).not.toHaveProperty('payload');
        expect(errObj).not.toHaveProperty('secretToken');

        // Check required minimal fields
        expect(errObj.eventId ?? errObj.id).toBe(event.id);
        expect(errObj.statusCode ?? errObj.status).toBe(404);
        expect(errObj.errorKind).toBe('permanent');
      }
    });

    it('does not include response body or headers when calling logger function', async () => {
      const event = makeDispatchedEvent({ id: 'evt-logger-test' });
      let loggedRecord: unknown;
      const mockLogger = vi.fn().mockImplementation((rec: unknown) => {
        loggedRecord = rec;
      });

      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 422,
          bodyText: '{"secretKey":"leaked","error":"Unprocessable"}',
          headers: { Authorization: 'Bearer token-123' },
        }),
      );

      await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
        logger: mockLogger,
      });

      expect(mockLogger).toHaveBeenCalledTimes(1);
      expect(loggedRecord).toBeDefined();

      const rec = loggedRecord as Record<string, unknown>;
      expect(rec).not.toHaveProperty('body');
      expect(rec).not.toHaveProperty('headers');
      expect(rec).not.toHaveProperty('responseHeaders');
      expect(rec).not.toHaveProperty('secretKey');

      expect(rec.eventId ?? rec.id).toBe('evt-logger-test');
      expect(rec.statusCode ?? rec.status).toBe(422);
      expect(rec.errorKind).toBe('permanent');
    });

    it('does not include response body or headers when calling logger object with error/warn methods', async () => {
      const event = makeDispatchedEvent({ id: 'evt-logger-obj' });
      const errorFn = vi.fn();
      const warnFn = vi.fn();
      const infoFn = vi.fn();

      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 500,
          bodyText: 'Internal database dump: secret_user_data',
          headers: { 'Set-Cookie': 'session=abc123secret' },
        }),
      );

      await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
        logger: { error: errorFn, warn: warnFn, info: infoFn },
      });

      const loggedCalls = [...errorFn.mock.calls, ...warnFn.mock.calls, ...infoFn.mock.calls];
      expect(loggedCalls.length).toBeGreaterThanOrEqual(1);

      const [firstRecord] = loggedCalls[0] as [Record<string, unknown>];
      expect(firstRecord).not.toHaveProperty('body');
      expect(firstRecord).not.toHaveProperty('headers');
      expect(firstRecord).not.toHaveProperty('responseHeaders');
      expect(firstRecord.eventId ?? firstRecord.id).toBe('evt-logger-obj');
      expect(firstRecord.statusCode ?? firstRecord.status).toBe(500);
      expect(firstRecord.errorKind).toBe('transient');
    });
  });

  // ---------------------------------------------------------------------------
  // 6. Acceptance criteria & Mutation checks (The 6 required guards)
  // ---------------------------------------------------------------------------

  describe('Acceptance criteria & Mutation guards (6 mandatory tests)', () => {
    it('guard 1: 4xx statuses (400, 401, 403, 404, 422) must NOT be classified as transient', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      for (const status of [400, 401, 403, 404, 422]) {
        const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status }));
        const result = await deliverHttpEvent(event, {
          resolver,
          fetch: mockFetch,
        });

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.errorKind).toBe('permanent');
          expect(result.errorKind).not.toBe('transient');
        }
      }
    });

    it('guard 2: 429 status must NOT be classified as permanent', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 429 }));

      const result = await deliverHttpEvent(event, {
        resolver,
        fetch: mockFetch,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.errorKind).toBe('transient');
        expect(result.errorKind).not.toBe('permanent');
      }
    });

    it('guard 3: Idempotency key MUST be sent in header and match event', async () => {
      const testKey = 'guard3-unique-idemp-key-555';
      const event = makeDispatchedEvent({ idempotency_key: testKey });
      let receivedKey: string | undefined;

      const mockFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        receivedKey = extractHeader(init?.headers, 'Idempotency-Key');
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const result = await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
      });

      expect(result.success).toBe(true);
      expect(receivedKey).toBeDefined();
      expect(receivedKey).toBe(testKey);
    });

    it('guard 4: Address must be assembled strictly via resolver, failing for unknown module', async () => {
      const event = makeDispatchedEvent({ event_type: 'custom.module.event' });
      const targetAddress = 'http://resolved-custom-addr:7777';
      let requestedUrl = '';

      const mockFetch = vi.fn().mockImplementation((url: string) => {
        requestedUrl = url;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const resolver = vi.fn().mockImplementation((mod: string) => {
        if (mod === 'custom-module' || mod === 'custom' || mod === 'custom.module.event') {
          return { state: 'enabled', address: targetAddress };
        }
        return { state: 'not_installed' };
      });

      const resKnown = await deliverHttpEvent(event, {
        moduleId: 'custom-module',
        resolver,
        fetch: mockFetch,
      });

      expect(resKnown.success).toBe(true);
      expect(requestedUrl).toBe(targetAddress);

      // Unknown module must fail without invoking network
      mockFetch.mockClear();
      const resUnknown = await deliverHttpEvent(event, {
        moduleId: 'nonexistent-module',
        resolver,
        fetch: mockFetch,
      });

      expect(mockFetch).not.toHaveBeenCalled();
      expect(resUnknown.success).toBe(false);
      if (!resUnknown.success) {
        expect(resUnknown.errorKind).toBe('permanent');
      }
    });

    it('guard 5: Timeout must return transient failure without throwing an unhandled exception', async () => {
      const event = makeDispatchedEvent();
      const resolver = () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' });

      const mockFetch = vi.fn().mockImplementation(() => {
        const err = new DOMException('Timeout aborted', 'AbortError');
        return Promise.reject(err);
      });

      // Must NOT throw
      let result: OutboxDeliveryResult | undefined;
      let errorThrown: unknown = null;

      try {
        result = await deliverHttpEvent(event, {
          resolver,
          fetch: mockFetch,
        });
      } catch (err) {
        errorThrown = err;
      }

      expect(errorThrown).toBeNull();
      expect(result).toBeDefined();
      expect(result?.success).toBe(false);
      if (result && !result.success) {
        expect(result.errorKind).toBe('transient');
      }
    });

    it('guard 6: Failure record must NOT contain response body text or data', async () => {
      const event = makeDispatchedEvent({ id: 'evt-guard-6' });
      const secretBody = 'CONFIDENTIAL_CUSTOMER_DATA_DO_NOT_LOG';
      let loggedArg: unknown = null;

      const mockLogger = vi.fn().mockImplementation((entry: unknown) => {
        loggedArg = entry;
      });

      const mockFetch = vi.fn().mockResolvedValue(
        makeMockResponse({
          status: 404,
          bodyText: secretBody,
        }),
      );

      const result = await deliverHttpEvent(event, {
        resolver: () => ({ state: 'enabled' as const, address: 'http://127.0.0.1:4000' }),
        fetch: mockFetch,
        logger: mockLogger,
      });

      expect(result.success).toBe(false);
      const strResult = JSON.stringify(result);
      expect(strResult.includes(secretBody)).toBe(false);

      expect(mockLogger).toHaveBeenCalledTimes(1);
      const strLogged = JSON.stringify(loggedArg);
      expect(strLogged.includes(secretBody)).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. Handler factory and function aliases
  // ---------------------------------------------------------------------------

  describe('Handler factory and exported aliases', () => {
    it('createHttpDeliveryHandler creates an OutboxDeliveryHandler with bound options', async () => {
      const event = makeDispatchedEvent();
      let capturedUrl = '';
      const mockFetch = vi.fn().mockImplementation((url: string) => {
        capturedUrl = url;
        return Promise.resolve(makeMockResponse({ status: 200 }));
      });

      const handler = createHttpDeliveryHandler({
        resolver: () => ({ state: 'enabled' as const, address: 'http://handler-bound:8000' }),
        fetch: mockFetch,
        endpoint: 'webhook',
      });

      expect(typeof handler).toBe('function');

      const result = await handler(event);
      expect(result.success).toBe(true);
      expect(capturedUrl).toBe('http://handler-bound:8000/webhook');
    });

    it('createHttpDeliveryHandlerDirect behaves identically', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));

      const handler = createHttpDeliveryHandlerDirect({
        resolver: () => ({ state: 'enabled' as const, address: 'http://direct-test:8000' }),
        fetch: mockFetch,
      });

      const result = await handler(event);
      expect(result.success).toBe(true);
    });

    it('deliverHttpEventDirect behaves identically to index export', async () => {
      const event = makeDispatchedEvent();
      const mockFetch = vi.fn().mockResolvedValue(makeMockResponse({ status: 200 }));
      const opts: HttpDeliveryOptions = {
        resolver: () => ({ state: 'enabled' as const, address: 'http://single-name-test:9000' }),
        fetch: mockFetch,
      };

      const resDirect = await deliverHttpEventDirect(event, opts);
      expect(resDirect.success).toBe(true);

      const resIndex = await deliverHttpEvent(event, opts);
      expect(resIndex.success).toBe(true);
    });

    it('removed aliases are absent from exports', async () => {
      const indexMod = (await import('../src/index.js')) as Record<string, unknown>;
      const deliveryMod = (await import('../src/http-delivery.js')) as Record<string, unknown>;
      const removedAliases = [
        'deliverEventToModule',
        'deliverToModule',
        'httpDeliveryHandler',
        'createModuleDeliveryHandler',
      ];
      for (const alias of removedAliases) {
        expect(alias in indexMod).toBe(false);
        expect(alias in deliveryMod).toBe(false);
      }
    });
  });
});

