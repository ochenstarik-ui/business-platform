import { createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import { normalizeTenantDomain } from '@krona/core';

import type { SqlClient, SqlPool } from './transaction.js';

export type TenantDomainLookupOptions = Readonly<{
  rateLimitSecret: string;
  attemptThreshold: number;
  attemptWindowMs: number;
  baseDelayMs: number;
  maximumDelayMs: number;
  minimumResponseMs: number;
}>;

export type TenantDomainLookupResult = Readonly<{
  domain: string;
  tenantName: string;
  defaultLocale: string;
}>;

export class TenantNotFoundError extends Error {
  public constructor(message = 'Tenant not found') {
    super(message);
    this.name = 'TenantNotFoundError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export type TenantDomainLookupDeps = Readonly<{
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
  elapsedNow?: () => number;
}>;

type AttemptRow = Readonly<{
  scope: string;
  subject_hash: string;
  failure_count: number;
  blocked_until: Date | string | number;
  last_failure_at: Date | string | number | null;
}>;

type ResolveTenantRow = Readonly<{
  tenant_id?: string;
  tenant_name?: string;
  tenantName?: string;
  default_locale?: string;
  defaultLocale?: string;
}>;

type VerifyOutcome =
  | { readonly kind: 'blocked'; readonly retryAfterMs: number }
  | { readonly kind: 'failure'; readonly retryAfterMs: number }
  | { readonly kind: 'success'; readonly retryAfterMs: 0; readonly result: TenantDomainLookupResult };

function rowsFrom<Row>(result: unknown): readonly Row[] {
  return (result as { rows?: readonly Row[] })?.rows ?? [];
}

function parseDateMs(value: Date | string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be positive`);
  return parsed;
}

export function tenantDomainLookupOptionsFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): TenantDomainLookupOptions {
  const options: TenantDomainLookupOptions = {
    rateLimitSecret: environment.AUTH_RATE_LIMIT_SECRET ?? '',
    attemptThreshold: positiveInteger(
      environment.AUTH_ATTEMPT_THRESHOLD,
      5,
      'AUTH_ATTEMPT_THRESHOLD',
    ),
    attemptWindowMs: positiveInteger(
      environment.AUTH_ATTEMPT_WINDOW_MS,
      15 * 60 * 1_000,
      'AUTH_ATTEMPT_WINDOW_MS',
    ),
    baseDelayMs: positiveInteger(environment.AUTH_BASE_DELAY_MS, 250, 'AUTH_BASE_DELAY_MS'),
    maximumDelayMs: positiveInteger(environment.AUTH_MAX_DELAY_MS, 8_000, 'AUTH_MAX_DELAY_MS'),
    minimumResponseMs: positiveInteger(
      environment.AUTH_MIN_RESPONSE_MS,
      250,
      'AUTH_MIN_RESPONSE_MS',
    ),
  };
  if (Buffer.byteLength(options.rateLimitSecret, 'utf8') < 32) {
    throw new Error('AUTH_RATE_LIMIT_SECRET must be at least 32 bytes');
  }
  if (options.maximumDelayMs < options.baseDelayMs) {
    throw new Error('AUTH_MAX_DELAY_MS must not be less than AUTH_BASE_DELAY_MS');
  }
  return options;
}

export class TenantDomainLookupService {
  private readonly pool: SqlPool;
  private readonly options: TenantDomainLookupOptions;
  private readonly now: () => number;
  private readonly delay: (milliseconds: number) => Promise<void>;
  private readonly elapsedNow: () => number;

  public constructor(
    pool: SqlPool,
    options: TenantDomainLookupOptions,
    deps?: TenantDomainLookupDeps,
  ) {
    if (Buffer.byteLength(options.rateLimitSecret, 'utf8') < 32) {
      throw new Error('AUTH_RATE_LIMIT_SECRET must be at least 32 bytes');
    }
    this.pool = pool;
    this.options = options;
    this.now = deps?.now ?? Date.now;
    this.delay =
      deps?.delay ??
      ((milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.elapsedNow =
      deps?.elapsedNow ?? (deps?.now !== undefined ? deps.now : () => performance.now());
  }

  public async lookup(
    candidate: unknown,
    sourceAddress: string,
  ): Promise<TenantDomainLookupResult> {
    const startedAt = this.elapsedNow();
    try {
      const outcome = await this.verifyAttempt(candidate, sourceAddress);
      if (outcome.retryAfterMs > 0) {
        await this.delay(outcome.retryAfterMs);
      }
      if (outcome.kind !== 'success') {
        throw new TenantNotFoundError();
      }
      return outcome.result;
    } finally {
      const remaining = this.options.minimumResponseMs - (this.elapsedNow() - startedAt);
      if (remaining > 0) {
        await this.delay(remaining);
      }
    }
  }

  private subjectHash(sourceAddress: string): string {
    return createHmac('sha256', this.options.rateLimitSecret)
      .update(`domain\0${sourceAddress}`)
      .digest('hex');
  }

  private async verifyAttempt(
    candidate: unknown,
    sourceAddress: string,
  ): Promise<VerifyOutcome> {
    const hash = this.subjectHash(sourceAddress);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const outcome = await this.verifyInsideTransaction(client, candidate, hash);
      await client.query('COMMIT');
      return outcome;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async verifyInsideTransaction(
    client: SqlClient,
    candidate: unknown,
    subjectHash: string,
  ): Promise<VerifyOutcome> {
    await client.query(
      `INSERT INTO auth_login_attempts (scope, subject_hash)
       VALUES ($1, $2)
       ON CONFLICT (scope, subject_hash) DO NOTHING`,
      ['domain', subjectHash],
    );

    const attempts = rowsFrom<AttemptRow>(
      await client.query(
        `SELECT scope, subject_hash, failure_count, blocked_until, last_failure_at
         FROM auth_login_attempts
         WHERE scope = $1 AND subject_hash = $2
         FOR UPDATE`,
        ['domain', subjectHash],
      ),
    );

    const attempt = attempts[0];
    const now = this.now();
    const blockedUntilMs = parseDateMs(attempt?.blocked_until) ?? 0;
    const blockedFor = Math.max(0, blockedUntilMs - now);

    if (blockedFor > 0) {
      return { kind: 'blocked', retryAfterMs: blockedFor };
    }

    const norm = normalizeTenantDomain(candidate);
    if (!norm.ok) {
      const retryAfterMs = await this.recordFailure(client, attempt, subjectHash, now);
      return { kind: 'failure', retryAfterMs };
    }

    const tenants = rowsFrom<ResolveTenantRow>(
      await client.query('SELECT * FROM resolve_tenant_by_domain($1)', [norm.value]),
    );

    if (tenants.length === 0) {
      const retryAfterMs = await this.recordFailure(client, attempt, subjectHash, now);
      return { kind: 'failure', retryAfterMs };
    }

    const tenant = tenants[0]!;
    return {
      kind: 'success',
      retryAfterMs: 0,
      result: {
        domain: norm.value,
        tenantName: tenant.tenant_name ?? tenant.tenantName ?? '',
        defaultLocale: tenant.default_locale ?? tenant.defaultLocale ?? '',
      },
    };
  }

  private async recordFailure(
    client: SqlClient,
    attempt: AttemptRow | undefined,
    subjectHash: string,
    now: number,
  ): Promise<number> {
    const lastFailureMs = parseDateMs(attempt?.last_failure_at);
    const insideWindow =
      lastFailureMs !== null && now - lastFailureMs <= this.options.attemptWindowMs;
    const previousFailureCount = attempt?.failure_count ?? 0;
    const failureCount = (insideWindow ? previousFailureCount : 0) + 1;
    const delayExponent = Math.max(0, failureCount - this.options.attemptThreshold);
    const nextDelay =
      failureCount < this.options.attemptThreshold
        ? 0
        : Math.min(this.options.maximumDelayMs, this.options.baseDelayMs * 2 ** delayExponent);

    await client.query(
      `UPDATE auth_login_attempts
       SET failure_count = $3, last_failure_at = $4, blocked_until = $5
       WHERE scope = $1 AND subject_hash = $2`,
      [
        'domain',
        subjectHash,
        failureCount,
        new Date(now),
        new Date(now + nextDelay),
      ],
    );

    return nextDelay;
  }
}
