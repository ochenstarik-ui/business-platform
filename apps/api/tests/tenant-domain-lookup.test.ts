import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  TenantDomainLookupService,
  TenantNotFoundError,
  type TenantDomainLookupOptions,
  type TenantDomainLookupResult,
} from '../src/tenant-domain-lookup.js';
import { createApiServer, MAX_BODY_BYTES } from '../src/server.js';
import type { TransactionClient } from '../src/transaction.js';

type Attempt = {
  scope: string;
  subject_hash: string;
  failure_count: number;
  blocked_until: Date;
  last_failure_at: Date | null;
};

type TenantRecord = {
  tenant_id: string;
  tenant_name: string;
  default_locale: string;
};

const defaultOptions: TenantDomainLookupOptions = {
  rateLimitSecret: 'test-secret-at-least-thirty-two-bytes-long',
  attemptThreshold: 3,
  attemptWindowMs: 60_000,
  baseDelayMs: 50,
  maximumDelayMs: 200,
  minimumResponseMs: 20,
};

function computeExpectedSubjectHash(secret: string, domain: string, sourceAddress: string): string {
  return createHmac('sha256', secret)
    .update(Buffer.from(`${domain}\0${sourceAddress}`))
    .digest('hex');
}

function createHarness(
  tenants: Record<string, TenantRecord> = {},
  optionsOverrides: Partial<TenantDomainLookupOptions> = {},
  initialAttempts: Map<string, Attempt> = new Map(),
) {
  const options = { ...defaultOptions, ...optionsOverrides };
  const attempts = new Map<string, Attempt>(initialAttempts);
  const executedQueries: { sql: string; parameters: readonly unknown[] }[] = [];
  const delays: number[] = [];
  let currentTime = Date.parse('2026-09-16T12:00:00.000Z');

  const keyFor = (scope: unknown, hash: unknown) => `${String(scope)}:${String(hash)}`;

  const client: TransactionClient = {
    query: vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
      executedQueries.push({ sql, parameters });

      if (sql.includes('resolve_tenant_by_domain')) {
        const candidate = parameters[0] as string;
        const tenant = tenants[candidate];
        if (tenant) {
          return {
            rows: [
              {
                tenant_id: tenant.tenant_id,
                tenant_name: tenant.tenant_name,
                default_locale: tenant.default_locale,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }

      if (sql.includes('auth_login_attempts')) {
        if (sql.includes('INSERT')) {
          const scope = (parameters.find((p) => typeof p === 'string' && p === 'domain') ??
            parameters[0]) as string;
          const subjectHash = (parameters.find(
            (p) => typeof p === 'string' && p.length === 64,
          ) ?? parameters[1]) as string;
          const key = keyFor(scope, subjectHash);
          if (!attempts.has(key)) {
            attempts.set(key, {
              scope,
              subject_hash: subjectHash,
              failure_count: 0,
              blocked_until: new Date(0),
              last_failure_at: null,
            });
          }
          return { rows: [], rowCount: 1 };
        }

        if (sql.includes('SELECT')) {
          for (const attempt of attempts.values()) {
            if (parameters.includes(attempt.scope) && parameters.includes(attempt.subject_hash)) {
              return { rows: [attempt], rowCount: 1 };
            }
          }
          return { rows: [], rowCount: 0 };
        }

        if (sql.includes('UPDATE')) {
          for (const attempt of attempts.values()) {
            if (parameters.includes(attempt.scope) && parameters.includes(attempt.subject_hash)) {
              for (const p of parameters) {
                if (typeof p === 'number') {
                  attempt.failure_count = p;
                }
                if (p instanceof Date) {
                  if (p.getTime() > currentTime) {
                    attempt.blocked_until = p;
                  } else {
                    attempt.last_failure_at = p;
                  }
                }
              }
            }
          }
          return { rows: [], rowCount: 1 };
        }

        if (sql.includes('DELETE')) {
          for (const [key, attempt] of attempts.entries()) {
            if (parameters.includes(attempt.scope) && parameters.includes(attempt.subject_hash)) {
              attempts.delete(key);
            }
          }
          return { rows: [], rowCount: 1 };
        }
      }

      return { rows: [], rowCount: 0 };
    }),
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn(async () => client),
    query: client.query,
  };

  const service = new TenantDomainLookupService(
    pool as ConstructorParameters<typeof TenantDomainLookupService>[0],
    options,
    {
      now: () => currentTime,
      delay: async (ms: number) => {
        delays.push(ms);
        currentTime += ms;
      },
    },
  );

  return {
    service,
    pool,
    client,
    attempts,
    executedQueries,
    delays,
    getNow: () => currentTime,
    advanceTime: (ms: number) => {
      currentTime += ms;
    },
  };
}

describe('TenantDomainLookupService', () => {
  it('exports TenantNotFoundError extending Error', () => {
    const error = new TenantNotFoundError('not found');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('TenantNotFoundError');
  });

  it('normalizes domain and returns tenantName, defaultLocale, domain without tenant_id on success', async () => {
    const harness = createHarness({
      'sushi-gedza': {
        tenant_id: '01J00000000000000000000001',
        tenant_name: 'Sushi & Gedza',
        default_locale: 'ru-RU',
      },
    });

    const result: TenantDomainLookupResult = await harness.service.lookup(
      '  Sushi-Gedza ',
      '192.168.1.10',
    );

    expect(result).toEqual({
      domain: 'sushi-gedza',
      tenantName: 'Sushi & Gedza',
      defaultLocale: 'ru-RU',
    });

    expect((result as Record<string, unknown>).tenant_id).toBeUndefined();
    expect(Object.keys(result).sort()).toEqual(['defaultLocale', 'domain', 'tenantName']);

    const resolveCall = harness.executedQueries.find((q) =>
      q.sql.includes('resolve_tenant_by_domain'),
    );
    expect(resolveCall).toBeDefined();
    expect(resolveCall?.parameters[0]).toBe('sushi-gedza');
  });

  it('does not execute DELETE on auth_login_attempts or reset counter on successful lookup', async () => {
    const initialAttempts = new Map<string, Attempt>();
    const secret = defaultOptions.rateLimitSecret;
    const expectedHash = computeExpectedSubjectHash(secret, 'domain', '192.168.1.10');
    initialAttempts.set(`domain:${expectedHash}`, {
      scope: 'domain',
      subject_hash: expectedHash,
      failure_count: 2,
      blocked_until: new Date(0),
      last_failure_at: new Date('2026-09-16T11:59:00.000Z'),
    });

    const harness = createHarness(
      {
        'sushi-gedza': {
          tenant_id: '01J00000000000000000000001',
          tenant_name: 'Sushi & Gedza',
          default_locale: 'ru-RU',
        },
      },
      {},
      initialAttempts,
    );

    const result = await harness.service.lookup('sushi-gedza', '192.168.1.10');
    expect(result.domain).toBe('sushi-gedza');

    const deleteCall = harness.executedQueries.find((q) =>
      q.sql.toLowerCase().includes('delete from auth_login_attempts'),
    );
    expect(deleteCall).toBeUndefined();

    const attempt = harness.attempts.get(`domain:${expectedHash}`);
    expect(attempt).toBeDefined();
    expect(attempt?.failure_count).toBe(2);
  });

  it('rejects invalid domain formats without calling resolve_tenant_by_domain', async () => {
    const invalidFormats = [
      'ab',
      'Суши',
      'a--b',
      '-start-dash',
      'end-dash-',
      '',
      '   ',
      'a.b',
      'domain_under',
      123,
      null,
      undefined,
      {},
      [],
    ];

    for (const invalid of invalidFormats) {
      const harness = createHarness({
        'sushi-gedza': {
          tenant_id: '01J00000000000000000000001',
          tenant_name: 'Sushi & Gedza',
          default_locale: 'ru-RU',
        },
      });

      await expect(harness.service.lookup(invalid, '192.168.1.10')).rejects.toBeInstanceOf(
        TenantNotFoundError,
      );

      const resolveCall = harness.executedQueries.find((q) =>
        q.sql.includes('resolve_tenant_by_domain'),
      );
      expect(resolveCall).toBeUndefined();

      const insertCall = harness.executedQueries.find((q) =>
        q.sql.includes('auth_login_attempts'),
      );
      expect(insertCall).toBeDefined();
    }
  });

  it('rejects with TenantNotFoundError when resolve_tenant_by_domain returns 0 rows', async () => {
    const harness = createHarness({});

    await expect(
      harness.service.lookup('unregistered-company', '192.168.1.10'),
    ).rejects.toBeInstanceOf(TenantNotFoundError);

    const resolveCall = harness.executedQueries.find((q) =>
      q.sql.includes('resolve_tenant_by_domain'),
    );
    expect(resolveCall).toBeDefined();
    expect(resolveCall?.parameters[0]).toBe('unregistered-company');

    const attemptsCall = harness.executedQueries.find((q) =>
      q.sql.includes('auth_login_attempts'),
    );
    expect(attemptsCall).toBeDefined();
  });

  it('records attempts with scope="domain" and HMAC-SHA256 subject_hash without clear-text source address', async () => {
    const harness = createHarness({});
    const sourceIp = '198.51.100.42';
    const secret = defaultOptions.rateLimitSecret;
    const expectedHash = computeExpectedSubjectHash(secret, 'domain', sourceIp);

    await expect(harness.service.lookup('invalid-format-ab', sourceIp)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    const insertOrSelect = harness.executedQueries.filter((q) =>
      q.sql.includes('auth_login_attempts'),
    );
    expect(insertOrSelect.length).toBeGreaterThan(0);

    const allParams = insertOrSelect.flatMap((q) => q.parameters);
    expect(allParams).toContain('domain');
    expect(allParams).toContain(expectedHash);
    expect(allParams).not.toContain(sourceIp);
  });

  it('blocks source and delays when failure count reaches threshold', async () => {
    const harness = createHarness(
      {},
      {
        attemptThreshold: 2,
        attemptWindowMs: 60_000,
        baseDelayMs: 50,
        maximumDelayMs: 200,
        minimumResponseMs: 0,
      },
    );

    const startTime = harness.getNow();

    await expect(harness.service.lookup('missing-1', '192.168.1.50')).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    await expect(harness.service.lookup('missing-2', '192.168.1.50')).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    const expectedHash = computeExpectedSubjectHash(
      defaultOptions.rateLimitSecret,
      'domain',
      '192.168.1.50',
    );
    const attempt = harness.attempts.get(`domain:${expectedHash}`);
    expect(attempt).toBeDefined();
    expect(attempt?.failure_count).toBeGreaterThanOrEqual(2);
    expect(attempt?.blocked_until.getTime()).toBe(startTime + 50);
    expect(harness.delays).toContain(50);
  });

  it('waits remaining block and rejects with TenantNotFoundError without calling resolve_tenant_by_domain when source is blocked', async () => {
    const secret = defaultOptions.rateLimitSecret;
    const sourceIp = '192.168.1.99';
    const expectedHash = computeExpectedSubjectHash(secret, 'domain', sourceIp);
    const initialAttempts = new Map<string, Attempt>();

    const blockRemainingMs = 150;
    const now = Date.parse('2026-09-16T12:00:00.000Z');
    initialAttempts.set(`domain:${expectedHash}`, {
      scope: 'domain',
      subject_hash: expectedHash,
      failure_count: 5,
      blocked_until: new Date(now + blockRemainingMs),
      last_failure_at: new Date(now - 10_000),
    });

    const harness = createHarness(
      {
        'sushi-gedza': {
          tenant_id: '01J00000000000000000000001',
          tenant_name: 'Sushi & Gedza',
          default_locale: 'ru-RU',
        },
      },
      { minimumResponseMs: 0 },
      initialAttempts,
    );

    await expect(harness.service.lookup('sushi-gedza', sourceIp)).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );

    expect(harness.delays).toContain(blockRemainingMs);

    const resolveCall = harness.executedQueries.find((q) =>
      q.sql.includes('resolve_tenant_by_domain'),
    );
    expect(resolveCall).toBeUndefined();
  });

  it('guarantees minimumResponseMs on any outcome', async () => {
    const harnessSuccess = createHarness(
      {
        'valid-org': {
          tenant_id: '01J00000000000000000000001',
          tenant_name: 'Valid Org',
          default_locale: 'ru-RU',
        },
      },
      { minimumResponseMs: 50 },
    );

    await harnessSuccess.service.lookup('valid-org', '10.0.0.1');
    expect(harnessSuccess.delays.length).toBeGreaterThan(0);
    expect(harnessSuccess.delays.reduce((acc, d) => acc + d, 0)).toBeGreaterThanOrEqual(50);

    const harnessFail = createHarness({}, { minimumResponseMs: 50 });
    await expect(harnessFail.service.lookup('invalid', '10.0.0.1')).rejects.toBeInstanceOf(
      TenantNotFoundError,
    );
    expect(harnessFail.delays.length).toBeGreaterThan(0);
    expect(harnessFail.delays.reduce((acc, d) => acc + d, 0)).toBeGreaterThanOrEqual(50);
  });
});

describe('HTTP Server integration (POST /sessions/domain)', () => {
  const servers: ReturnType<typeof createApiServer>[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((server) => {
        server.closeAllConnections();
        return new Promise<void>((resolve) => server.close(() => resolve()));
      }),
    );
  });

  async function startServer(optionsOverrides?: Partial<Parameters<typeof createApiServer>[0]>): Promise<{
    url: string;
    mockLookup: ReturnType<typeof vi.fn>;
  }> {
    const mockLookup = vi.fn();
    const tenantDomainLookupService = {
      lookup: mockLookup,
    };

    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      tenantDomainLookupService: optionsOverrides?.tenantDomainLookupService !== undefined
        ? optionsOverrides.tenantDomainLookupService
        : (tenantDomainLookupService as Parameters<typeof createApiServer>[0]['tenantDomainLookupService']),
      ...optionsOverrides,
    });

    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Expected TCP address');
    }

    return {
      url: `http://127.0.0.1:${address.port}`,
      mockLookup,
    };
  }

  async function requestDomain(
    url: string,
    body: unknown,
    headers: Record<string, string> = { 'content-type': 'application/json' },
  ): Promise<Response> {
    const serialized = typeof body === 'string' ? body : JSON.stringify(body);
    return fetch(`${url}/sessions/domain`, {
      method: 'POST',
      headers,
      body: serialized,
      signal: AbortSignal.timeout(2000),
    });
  }

  it('returns 503 authentication_unavailable when tenantDomainLookupService is not configured', async () => {
    const { url } = await startServer({ tenantDomainLookupService: undefined });

    const response = await requestDomain(url, { domain: 'sushi-gedza' });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      status: 'authentication_unavailable',
    });
  });

  it('returns 415 when Content-Type is not application/json', async () => {
    const { url, mockLookup } = await startServer();

    const response = await requestDomain(url, 'domain=sushi-gedza', {
      'content-type': 'text/plain',
    });

    expect(response.status).toBe(415);
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it('returns 413 when request body exceeds MAX_BODY_BYTES', async () => {
    const { url, mockLookup } = await startServer();

    const oversized = 'x'.repeat(MAX_BODY_BYTES + 1024);
    let response: Response | undefined;
    let connectionAborted = false;
    try {
      response = await requestDomain(url, { domain: oversized });
    } catch {
      connectionAborted = true;
    }

    if (response !== undefined) {
      expect(response.status).toBe(413);
    } else {
      expect(connectionAborted).toBe(true);
    }
    expect(mockLookup).not.toHaveBeenCalled();
  });

  it('returns 404 tenant_not_found when body is missing domain or domain is not a string', async () => {
    const { url, mockLookup } = await startServer();

    const invalidBodies = [
      {},
      { domain: 123 },
      { domain: null },
      { domain: true },
      { domain: ['invalid'] },
      { other: 'field' },
    ];

    for (const body of invalidBodies) {
      const response = await requestDomain(url, body);

      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({
        status: 'tenant_not_found',
      });
      expect(mockLookup).not.toHaveBeenCalled();
    }
  });

  it('returns 200 with domain, tenantName, defaultLocale on successful lookup', async () => {
    const { url, mockLookup } = await startServer();
    mockLookup.mockResolvedValueOnce({
      domain: 'sushi-gedza',
      tenantName: 'Sushi & Gedza',
      defaultLocale: 'ru-RU',
    });

    const response = await requestDomain(url, { domain: 'Sushi-Gedza' });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      domain: 'sushi-gedza',
      tenantName: 'Sushi & Gedza',
      defaultLocale: 'ru-RU',
    });
    expect((body as Record<string, unknown>).tenant_id).toBeUndefined();
    expect(mockLookup).toHaveBeenCalledWith('Sushi-Gedza', expect.any(String));
  });

  it('returns 404 tenant_not_found when service throws TenantNotFoundError', async () => {
    const { url, mockLookup } = await startServer();
    mockLookup.mockRejectedValueOnce(new TenantNotFoundError('domain not found'));

    const response = await requestDomain(url, { domain: 'unknown-corp' });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      status: 'tenant_not_found',
    });
  });

  it('ensures invalid format and unregistered domain produce byte-for-byte identical 404 responses', async () => {
    const { url, mockLookup } = await startServer();

    mockLookup.mockImplementation(async (candidate: unknown) => {
      throw new TenantNotFoundError(`Not found: ${String(candidate)}`);
    });

    const invalidFormatResponse = await requestDomain(url, { domain: 'a--b' });
    const unregisteredResponse = await requestDomain(url, { domain: 'nonexistent-tenant' });

    expect(invalidFormatResponse.status).toBe(404);
    expect(unregisteredResponse.status).toBe(404);

    const invalidBody = await invalidFormatResponse.text();
    const unregisteredBody = await unregisteredResponse.text();

    expect(invalidBody).toBe(unregisteredBody);
    expect(JSON.parse(invalidBody)).toEqual({ status: 'tenant_not_found' });
  });

  it('never returns the candidate input value in the error response', async () => {
    const { url, mockLookup } = await startServer();
    mockLookup.mockRejectedValue(new TenantNotFoundError());

    const sensitiveInputs = [
      'ab',
      'Суши',
      'secret-unregistered-domain',
      '<script>alert(1)</script>',
    ];

    for (const input of sensitiveInputs) {
      const response = await requestDomain(url, { domain: input });

      const bodyText = await response.text();
      expect(bodyText).not.toContain(input);

      for (const [headerKey, headerVal] of response.headers.entries()) {
        if (headerKey.toLowerCase() === 'x-request-id') continue;
        expect(headerKey).not.toContain(input);
        expect(headerVal).not.toContain(input);
      }
    }
  });

  it('returns 500 internal_error when lookup throws an unexpected error', async () => {
    const { url, mockLookup } = await startServer();
    mockLookup.mockRejectedValueOnce(new Error('Unexpected DB connection timeout'));

    const response = await requestDomain(url, { domain: 'sushi-gedza' });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      status: 'internal_error',
    });
  });
});
