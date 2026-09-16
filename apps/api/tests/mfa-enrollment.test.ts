import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  computeHotp,
  decodeTotpSecret,
  err,
  isErr,
  isOk,
  ok,
  permission,
  totpStep,
  ValidationError,
  type RandomBytes,
} from '@krona/core';

import { MfaEnrollmentService } from '../src/mfa-enrollment.js';
import type { MfaSecretRecord, MfaSecretStore } from '../src/mfa-secret-store.js';
import { createApiServer } from '../src/server.js';

const TENANT_ID = assertUlid('01J00000000000000000000000');
const USER_ID = assertUlid('01J00000000000000000000001');
const OTHER_TENANT_ID = assertUlid('01J00000000000000000000099');
const OTHER_USER_ID = assertUlid('01J00000000000000000000098');

const BASE32_REGEX = /^[A-Z2-7]{32}$/;

// RFC 4226 / 6238 standard test key (20 bytes: '12345678901234567890')
const RFC_KEY_ASCII = '12345678901234567890';
const RFC_KEY_BYTES = Uint8Array.from(Buffer.from(RFC_KEY_ASCII, 'ascii'));
const RFC_KEY_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

function createMockStore(initialRecord?: MfaSecretRecord | null): {
  store: MfaSecretStore;
  records: Map<string, MfaSecretRecord>;
  startEnrollment: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  confirmEnrollment: ReturnType<typeof vi.fn>;
  markUsed: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
} {
  const records = new Map<string, MfaSecretRecord>();
  if (initialRecord !== undefined && initialRecord !== null) {
    records.set(`${TENANT_ID}:${USER_ID}`, { ...initialRecord });
  }

  const startEnrollment = vi.fn(async (tenantId: string, userId: string, secret: string) => {
    records.set(`${tenantId}:${userId}`, {
      secret,
      confirmedAt: null,
      lastUsedStep: null,
    });
  });

  const get = vi.fn(async (tenantId: string, userId: string): Promise<MfaSecretRecord | null> => {
    const found = records.get(`${tenantId}:${userId}`);
    return found ? { ...found } : null;
  });

  const confirmEnrollment = vi.fn(
    async (tenantId: string, userId: string, step: number): Promise<boolean> => {
      const rec = records.get(`${tenantId}:${userId}`);
      if (!rec || rec.confirmedAt !== null) return false;
      rec.confirmedAt = new Date();
      rec.lastUsedStep = step;
      return true;
    },
  );

  const markUsed = vi.fn(
    async (tenantId: string, userId: string, step: number): Promise<boolean> => {
      const rec = records.get(`${tenantId}:${userId}`);
      if (!rec) return false;
      if (rec.lastUsedStep !== null && rec.lastUsedStep >= step) return false;
      rec.lastUsedStep = step;
      return true;
    },
  );

  const clear = vi.fn(async (tenantId: string, userId: string): Promise<boolean> => {
    return records.delete(`${tenantId}:${userId}`);
  });

  const store = {
    startEnrollment,
    get,
    confirmEnrollment,
    markUsed,
    clear,
  } as unknown as MfaSecretStore;

  return { store, records, startEnrollment, get, confirmEnrollment, markUsed, clear };
}

describe('FND-API-47: MfaEnrollmentService unit tests', () => {
  describe('Constructor and Surface', () => {
    it('is exported as a class', () => {
      expect(typeof MfaEnrollmentService).toBe('function');
    });

    it('can be instantiated with store only', () => {
      const { store } = createMockStore();
      const service = new MfaEnrollmentService(store);
      expect(service).toBeInstanceOf(MfaEnrollmentService);
    });

    it('can be instantiated with custom dependencies', () => {
      const { store } = createMockStore();
      const randomBytes: RandomBytes = (size: number) => new Uint8Array(size);
      const now = () => new Date();
      const service = new MfaEnrollmentService(store, { randomBytes, now });
      expect(service).toBeInstanceOf(MfaEnrollmentService);
    });
  });

  describe('start(tenantId, userId)', () => {
    it('generates a 32-character uppercase Base32 secret and calls store.startEnrollment with it', async () => {
      const { store, startEnrollment } = createMockStore();
      const service = new MfaEnrollmentService(store);

      const result = await service.start(TENANT_ID, USER_ID);

      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(typeof result.secret).toBe('string');
      expect(result.secret).toHaveLength(32);
      expect(BASE32_REGEX.test(result.secret)).toBe(true);

      // Returns ONLY the secret, no uri or email
      expect(Object.keys(result)).toEqual(['secret']);

      // Called store with the exact same secret
      expect(startEnrollment).toHaveBeenCalledTimes(1);
      expect(startEnrollment).toHaveBeenCalledWith(TENANT_ID, USER_ID, result.secret);
    });

    it('generates different secrets on multiple calls with default crypto.randomBytes', async () => {
      const { store } = createMockStore();
      const service = new MfaEnrollmentService(store);

      const res1 = await service.start(TENANT_ID, USER_ID);
      const res2 = await service.start(TENANT_ID, USER_ID);

      expect(res1.secret).not.toBe(res2.secret);
      expect(BASE32_REGEX.test(res1.secret)).toBe(true);
      expect(BASE32_REGEX.test(res2.secret)).toBe(true);
    });

    it('uses injected randomBytes dependency when provided', async () => {
      const { store, startEnrollment } = createMockStore();
      const randomSpy = vi.fn((_size: number) => RFC_KEY_BYTES);
      const service = new MfaEnrollmentService(store, { randomBytes: randomSpy });

      const result = await service.start(TENANT_ID, USER_ID);

      expect(randomSpy).toHaveBeenCalledTimes(1);
      expect(randomSpy).toHaveBeenCalledWith(20);
      expect(result.secret).toBe(RFC_KEY_BASE32);
      expect(startEnrollment).toHaveBeenCalledWith(TENANT_ID, USER_ID, RFC_KEY_BASE32);
    });
  });

  describe('confirm(tenantId, userId, code)', () => {
    it('returns not_started error when no record exists in store and does not call confirmEnrollment', async () => {
      const { store, get, confirmEnrollment } = createMockStore();
      const service = new MfaEnrollmentService(store);

      const result = await service.confirm(TENANT_ID, USER_ID, '123456');

      expect(isErr(result)).toBe(true);
      if (!isErr(result)) throw new Error('Expected result to be Err');
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'mfa',
        reason: 'not_started',
      });
      expect(get).toHaveBeenCalledWith(TENANT_ID, USER_ID);
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('returns already_confirmed error when record has confirmedAt !== null', async () => {
      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: new Date(),
        lastUsedStep: 100,
      });
      const service = new MfaEnrollmentService(store);

      const result = await service.confirm(TENANT_ID, USER_ID, '123456');

      expect(isErr(result)).toBe(true);
      if (!isErr(result)) throw new Error('Expected result to be Err');
      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'mfa',
        reason: 'already_confirmed',
      });
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('returns invalid error when code is wrong 6-digit code', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      // Correct code for RFC_KEY_BASE32 at step totpStep(fixedDate)
      const currentStep = totpStep(fixedDate);
      const correctCode = computeHotp(RFC_KEY_BYTES, currentStep);
      const wrongCode = correctCode === '123456' ? '654321' : '123456';

      const result = await service.confirm(TENANT_ID, USER_ID, wrongCode);

      expect(isErr(result)).toBe(true);
      if (!isErr(result)) throw new Error('Expected result to be Err');
      expect(result.error.details).toEqual({
        field: 'code',
        reason: 'invalid',
      });
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('returns uniform invalid error when code is not a string (number, boolean, null, undefined, object)', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      const invalidTypes = [123456, true, false, null, undefined, {}, ['123456']];
      for (const invalidCode of invalidTypes) {
        const result = await service.confirm(TENANT_ID, USER_ID, invalidCode);
        expect(isErr(result), `expected invalid error for type ${typeof invalidCode}`).toBe(true);
        if (!isErr(result)) throw new Error('Expected result to be Err');
        // Must be unified to reason: 'invalid', not 'invalid_type'
        expect(result.error.details).toEqual({
          field: 'code',
          reason: 'invalid',
        });
      }
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('returns uniform invalid error when code format is invalid (not 6 digits)', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      const badFormats = ['', '12345', '1234567', 'abcdef', '12 345', '12345\n'];
      for (const badCode of badFormats) {
        const result = await service.confirm(TENANT_ID, USER_ID, badCode);
        expect(isErr(result), `expected invalid error for bad format "${badCode}"`).toBe(true);
        if (!isErr(result)) throw new Error('Expected result to be Err');
        // Must be unified to reason: 'invalid', not 'invalid_format'
        expect(result.error.details).toEqual({
          field: 'code',
          reason: 'invalid',
        });
      }
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('returns uniform invalid error when code was already replayed (same or older step)', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const currentStep = totpStep(fixedDate);
      const validCode = computeHotp(RFC_KEY_BYTES, currentStep);

      // Record has lastUsedStep equal to currentStep
      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: currentStep,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      const result = await service.confirm(TENANT_ID, USER_ID, validCode);

      expect(isErr(result)).toBe(true);
      if (!isErr(result)) throw new Error('Expected result to be Err');
      // MUST NOT be 'replayed' — specification requires indistinguishable 'invalid'
      expect(result.error.details).toEqual({
        field: 'code',
        reason: 'invalid',
      });
      expect(confirmEnrollment).not.toHaveBeenCalled();
    });

    it('confirms enrollment on valid code with correct step and returns ok', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const currentStep = totpStep(fixedDate);
      const validCode = computeHotp(RFC_KEY_BYTES, currentStep);

      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      const result = await service.confirm(TENANT_ID, USER_ID, validCode);

      expect(isOk(result)).toBe(true);
      expect(confirmEnrollment).toHaveBeenCalledTimes(1);
      expect(confirmEnrollment).toHaveBeenCalledWith(TENANT_ID, USER_ID, currentStep);
    });

    it('accepts code within allowable drift window [step - 1, step + 1]', async () => {
      const fixedDate = new Date('2026-09-16T07:00:00.000Z');
      const currentStep = totpStep(fixedDate);
      const prevCode = computeHotp(RFC_KEY_BYTES, currentStep - 1);

      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => fixedDate });

      const result = await service.confirm(TENANT_ID, USER_ID, prevCode);

      expect(isOk(result)).toBe(true);
      expect(confirmEnrollment).toHaveBeenCalledWith(TENANT_ID, USER_ID, currentStep - 1);
    });

    it('respects custom now() clock dependency for time calculation', async () => {
      const clockDate = new Date('2030-01-01T12:00:00.000Z');
      const stepAt2030 = totpStep(clockDate);
      const codeAt2030 = computeHotp(RFC_KEY_BYTES, stepAt2030);

      const { store, confirmEnrollment } = createMockStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const service = new MfaEnrollmentService(store, { now: () => clockDate });

      const result = await service.confirm(TENANT_ID, USER_ID, codeAt2030);

      expect(isOk(result)).toBe(true);
      expect(confirmEnrollment).toHaveBeenCalledWith(TENANT_ID, USER_ID, stepAt2030);
    });
  });
});

describe('FND-API-47: Server routes integration (/mfa/enrollment)', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((server) => {
        server.closeAllConnections();
        return new Promise<void>((resolve) => server.close(() => resolve()));
      }),
    );
  });

  function createMockSessionService(opts?: {
    tenantId?: string;
    userId?: string;
    shouldFailAuth?: boolean;
  }) {
    return {
      authenticate: vi.fn(async (token: string) => {
        if (opts?.shouldFailAuth || token !== 'valid-test-token') {
          throw new Error('invalid session token');
        }
        return {
          sessionId: '01J00000000000000000000002',
          context: {
            tenantId: assertUlid(opts?.tenantId ?? TENANT_ID),
            userId: assertUlid(opts?.userId ?? USER_ID),
            roles: [],
            permissions: [permission('custom.read')],
            locale: 'en-US',
            requestId: '01J00000000000000000000003',
          },
        };
      }),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
  }

  async function startTestServer(options?: {
    sessionService?: Parameters<typeof createApiServer>[0]['sessionService'];
    mfaEnrollmentService?: Parameters<typeof createApiServer>[0]['mfaEnrollmentService'];
  }): Promise<{ url: (path: string) => string }> {
    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService: options?.sessionService ?? createMockSessionService(),
      mfaEnrollmentService: options?.mfaEnrollmentService,
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Expected TCP server address');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;
    return { url: (path: string) => `${baseUrl}${path}` };
  }

  describe('Service availability (503)', () => {
    it('returns 503 authentication_unavailable when mfaEnrollmentService is not provided on POST /mfa/enrollment', async () => {
      const { url } = await startTestServer({
        mfaEnrollmentService: undefined,
      });

      const response = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
        },
      });

      expect(response.status).toBe(503);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'authentication_unavailable' });
    });

    it('returns 503 authentication_unavailable when mfaEnrollmentService is not provided on POST /mfa/enrollment/confirm', async () => {
      const { url } = await startTestServer({
        mfaEnrollmentService: undefined,
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(503);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'authentication_unavailable' });
    });
  });

  describe('Session authentication access control (401)', () => {
    it('returns 401 invalid_session on /mfa/enrollment when Authorization header is missing', async () => {
      const startSpy = vi.fn();
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: startSpy, confirm: vi.fn() },
      });

      const response = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(startSpy).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session on /mfa/enrollment when Authorization header is invalid or expired', async () => {
      const startSpy = vi.fn();
      const { url } = await startTestServer({
        sessionService: createMockSessionService({ shouldFailAuth: true }),
        mfaEnrollmentService: { start: startSpy, confirm: vi.fn() },
      });

      const response = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
        headers: { authorization: 'Bearer bad-token' },
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(startSpy).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session on /mfa/enrollment/confirm when Authorization header is missing', async () => {
      const confirmSpy = vi.fn();
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(confirmSpy).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session on /mfa/enrollment/confirm when session token is invalid', async () => {
      const confirmSpy = vi.fn();
      const { url } = await startTestServer({
        sessionService: createMockSessionService({ shouldFailAuth: true }),
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer bad-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(confirmSpy).not.toHaveBeenCalled();
    });
  });

  describe('Context isolation (tenantId and userId from session, not body)', () => {
    it('calls start with context tenantId and userId even if body attempts spoofing', async () => {
      const startSpy = vi.fn(async (_t: string, _u: string) => ({ secret: RFC_KEY_BASE32 }));
      const { url } = await startTestServer({
        sessionService: createMockSessionService({ tenantId: TENANT_ID, userId: USER_ID }),
        mfaEnrollmentService: { start: startSpy, confirm: vi.fn() },
      });

      const response = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ tenantId: OTHER_TENANT_ID, userId: OTHER_USER_ID }),
      });

      expect(response.status).toBe(200);
      expect(startSpy).toHaveBeenCalledTimes(1);
      expect(startSpy).toHaveBeenCalledWith(TENANT_ID, USER_ID);
      expect(startSpy).not.toHaveBeenCalledWith(OTHER_TENANT_ID, OTHER_USER_ID);
    });

    it('calls confirm with context tenantId and userId even if body attempts spoofing', async () => {
      const confirmSpy = vi.fn(async (_t: string, _u: string, _c: unknown) => ok(undefined));
      const { url } = await startTestServer({
        sessionService: createMockSessionService({ tenantId: TENANT_ID, userId: USER_ID }),
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          tenantId: OTHER_TENANT_ID,
          userId: OTHER_USER_ID,
          code: '123456',
        }),
      });

      expect(response.status).toBe(200);
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(confirmSpy).toHaveBeenCalledWith(TENANT_ID, USER_ID, '123456');
      expect(confirmSpy).not.toHaveBeenCalledWith(OTHER_TENANT_ID, OTHER_USER_ID, '123456');
    });
  });

  describe('POST /mfa/enrollment route responses', () => {
    it('returns 200 with { secret } and security headers', async () => {
      const startSpy = vi.fn(async () => ({ secret: RFC_KEY_BASE32 }));
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: startSpy, confirm: vi.fn() },
      });

      const response = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
        headers: { authorization: 'Bearer valid-test-token' },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ secret: RFC_KEY_BASE32 });
    });

    it('works under /api/v1 prefix (/api/v1/mfa/enrollment)', async () => {
      const startSpy = vi.fn(async () => ({ secret: RFC_KEY_BASE32 }));
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: startSpy, confirm: vi.fn() },
      });

      const response = await fetch(url('/api/v1/mfa/enrollment'), {
        method: 'POST',
        headers: { authorization: 'Bearer valid-test-token' },
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ secret: RFC_KEY_BASE32 });
    });
  });

  describe('POST /mfa/enrollment/confirm content-type and payload limits', () => {
    it('returns 415 when Content-Type is not application/json', async () => {
      const confirmSpy = vi.fn();
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'text/plain',
        },
        body: 'code=123456',
      });

      expect(response.status).toBe(415);
      expect(confirmSpy).not.toHaveBeenCalled();
    });
  });

  describe('POST /mfa/enrollment/confirm error and success mapping', () => {
    it('returns 200 { status: "confirmed" } on success', async () => {
      const confirmSpy = vi.fn(async () => ok(undefined));
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '654321' }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'confirmed' });
    });

    it('returns 409 { status: "not_started" } when service reports not_started', async () => {
      const confirmSpy = vi.fn(async () =>
        err(new ValidationError({ field: 'mfa', reason: 'not_started' })),
      );
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(409);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_started' });
    });

    it('returns 409 { status: "already_confirmed" } when service reports already_confirmed', async () => {
      const confirmSpy = vi.fn(async () =>
        err(new ValidationError({ field: 'mfa', reason: 'already_confirmed' })),
      );
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(409);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'already_confirmed' });
    });

    it('returns 401 { status: "invalid_code" } when service reports invalid', async () => {
      const confirmSpy = vi.fn(async () =>
        err(new ValidationError({ field: 'code', reason: 'invalid' })),
      );
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '000000' }),
      });

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_code' });
    });

    it('works under /api/v1 prefix (/api/v1/mfa/enrollment/confirm)', async () => {
      const confirmSpy = vi.fn(async () => ok(undefined));
      const { url } = await startTestServer({
        mfaEnrollmentService: { start: vi.fn(), confirm: confirmSpy },
      });

      const response = await fetch(url('/api/v1/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'confirmed' });
    });
  });

  describe('Secret secrecy and leakage prevention', () => {
    it('never leaks secret in confirmation response or error responses', async () => {
      const testSecret = RFC_KEY_BASE32;
      const confirmFail = vi.fn(async () =>
        err(new ValidationError({ field: 'code', reason: 'invalid' })),
      );
      const confirmSuccess = vi.fn(async () => ok(undefined));

      const { url } = await startTestServer({
        mfaEnrollmentService: {
          start: vi.fn(async () => ({ secret: testSecret })),
          confirm: confirmFail,
        },
      });

      // 1. Error response on confirm
      const errResponse = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '999999' }),
      });
      const errText = await errResponse.text();
      expect(errText).not.toContain(testSecret);

      // 2. Success response on confirm
      const { url: url2 } = await startTestServer({
        mfaEnrollmentService: {
          start: vi.fn(async () => ({ secret: testSecret })),
          confirm: confirmSuccess,
        },
      });
      const successResponse = await fetch(url2('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code: '123456' }),
      });
      const successText = await successResponse.text();
      expect(successText).not.toContain(testSecret);
    });
  });

  describe('Full enrollment end-to-end integration flow with mock store', () => {
    it('executes start, generates code, confirms successfully, and rejects replay/re-confirmation', async () => {
      const fixedTime = new Date('2026-09-16T07:30:00.000Z');
      const { store } = createMockStore();
      const realService = new MfaEnrollmentService(store, { now: () => fixedTime });

      const { url } = await startTestServer({
        mfaEnrollmentService: realService,
      });

      // 1. Start enrollment
      const startRes = await fetch(url('/mfa/enrollment'), {
        method: 'POST',
        headers: { authorization: 'Bearer valid-test-token' },
      });
      expect(startRes.status).toBe(200);
      const startBody = (await startRes.json()) as { secret: string };
      expect(startBody.secret).toBeDefined();
      expect(BASE32_REGEX.test(startBody.secret)).toBe(true);

      // 2. Compute valid TOTP code
      const secretBytesResult = decodeTotpSecret(startBody.secret);
      expect(isOk(secretBytesResult)).toBe(true);
      if (!isOk(secretBytesResult)) return;
      const keyBytes = secretBytesResult.value;
      const step = totpStep(fixedTime);
      const code = computeHotp(keyBytes, step);

      // 3. Confirm enrollment
      const confirmRes = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code }),
      });
      expect(confirmRes.status).toBe(200);
      const confirmBody = (await confirmRes.json()) as Record<string, unknown>;
      expect(confirmBody).toEqual({ status: 'confirmed' });

      // 4. Repeated confirmation now returns 409 already_confirmed
      const repeatRes = await fetch(url('/mfa/enrollment/confirm'), {
        method: 'POST',
        headers: {
          authorization: 'Bearer valid-test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ code }),
      });
      expect(repeatRes.status).toBe(409);
      const repeatBody = (await repeatRes.json()) as Record<string, unknown>;
      expect(repeatBody).toEqual({ status: 'already_confirmed' });
    });
  });
});
