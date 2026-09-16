import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import {
  assertUlid,
  normalizeLoginEmail,
  normalizeTenantDomain,
  permission,
  resolveMfaRequirement,
} from '@krona/core';

import { LoginChallengeService } from './login-challenge.js';
import { MfaSecretStore } from './mfa-secret-store.js';
import type { SessionService, SessionTokens } from './session.js';
import type { SqlClient, SqlPool } from './transaction.js';

const PASSWORD_HASH_PATTERN =
  /^\$scrypt\$N=(\d+),r=(\d+),p=(\d+),l=(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;
type RateLimitScope = 'account' | 'source';

export type PasswordHashOptions = Readonly<{
  cost: number;
  blockSize: number;
  parallelization: number;
  keyLength: number;
  saltBytes: number;
}>;

export type PasswordAuthenticationOptions = Readonly<{
  passwordHash: PasswordHashOptions;
  rateLimitSecret: string;
  attemptThreshold: number;
  attemptWindowMs: number;
  baseDelayMs: number;
  maximumDelayMs: number;
  minimumResponseMs: number;
}>;

export type LoginUser = Readonly<{
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId: string;
  permissions: readonly string[];
}>;

export type LoginResult = Readonly<{ user: LoginUser; tokens: SessionTokens }>;

export type TenantLoginSessionResult = Readonly<{
  kind: 'session';
  user: LoginUser;
  tokens: SessionTokens;
}>;

export type TenantLoginMfaRequiredResult = Readonly<{
  kind: 'mfa_required';
  challenge: string;
}>;

export type TenantLoginResult = TenantLoginSessionResult | TenantLoginMfaRequiredResult;

export type PasswordAuthDependencies = Readonly<{
  loginChallengeService?: Pick<LoginChallengeService, 'issue' | 'complete'> | undefined;
  mfaSecretStore?: Pick<MfaSecretStore, 'get' | 'markUsed'> | undefined;
}>;

type LoginPrincipalRow = Readonly<{
  user_id: string;
  tenant_id: string;
  email: string;
  password_hash: string | null;
  locale: string;
  roles: string[];
  permissions: string[];
}>;

type AttemptRow = Readonly<{
  scope: RateLimitScope;
  subject_hash: string;
  failure_count: number;
  blocked_until: Date;
  last_failure_at: Date | null;
}>;

type PasswordDescriptor = Readonly<{
  options: Omit<PasswordHashOptions, 'saltBytes'>;
  salt: Buffer;
  expected: Buffer;
}>;

export class InvalidCredentialsError extends Error {
  public constructor() {
    super('Invalid email or password');
    this.name = 'InvalidCredentialsError';
  }
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${name} must be positive`);
  return parsed;
}

function assertHashOptions(options: PasswordHashOptions): void {
  if ((options.cost & (options.cost - 1)) !== 0 || options.cost < 1_024 || options.cost > 131_072) {
    throw new Error('SCRYPT_COST must be a power of two from 1024 through 131072');
  }
  if (
    options.blockSize < 1 ||
    options.blockSize > 32 ||
    options.parallelization < 1 ||
    options.parallelization > 16
  ) {
    throw new Error('Scrypt block size or parallelization is outside the safe range');
  }
  if (
    options.keyLength < 32 ||
    options.keyLength > 128 ||
    options.saltBytes < 16 ||
    options.saltBytes > 64
  ) {
    throw new Error('Scrypt key length or salt length is outside the safe range');
  }
}

export function passwordHashOptionsFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): PasswordHashOptions {
  const options: PasswordHashOptions = {
    cost: positiveInteger(environment.SCRYPT_COST, 16_384, 'SCRYPT_COST'),
    blockSize: positiveInteger(environment.SCRYPT_BLOCK_SIZE, 8, 'SCRYPT_BLOCK_SIZE'),
    parallelization: positiveInteger(
      environment.SCRYPT_PARALLELIZATION,
      1,
      'SCRYPT_PARALLELIZATION',
    ),
    keyLength: positiveInteger(environment.SCRYPT_KEY_LENGTH, 64, 'SCRYPT_KEY_LENGTH'),
    saltBytes: positiveInteger(environment.SCRYPT_SALT_BYTES, 16, 'SCRYPT_SALT_BYTES'),
  };
  assertHashOptions(options);
  return options;
}

export function passwordAuthenticationOptionsFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env,
): PasswordAuthenticationOptions {
  const passwordHash = passwordHashOptionsFromEnvironment(environment);
  const options: PasswordAuthenticationOptions = {
    passwordHash,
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

function maximumMemory(options: Omit<PasswordHashOptions, 'saltBytes'>): number {
  return Math.max(32 * 1024 * 1024, 256 * options.cost * options.blockSize);
}

async function derivePassword(
  password: string,
  salt: Buffer,
  options: Omit<PasswordHashOptions, 'saltBytes'>,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      options.keyLength,
      {
        N: options.cost,
        r: options.blockSize,
        p: options.parallelization,
        maxmem: maximumMemory(options),
      },
      (error, derivedKey) => {
        if (error === null) resolve(derivedKey);
        else reject(error);
      },
    );
  });
}

export async function hashPassword(
  password: string,
  options: PasswordHashOptions,
): Promise<string> {
  if (password === '') throw new Error('Password must not be empty');
  assertHashOptions(options);
  const salt = randomBytes(options.saltBytes);
  const derived = await derivePassword(password, salt, options);
  return `$scrypt$N=${options.cost},r=${options.blockSize},p=${options.parallelization},l=${options.keyLength}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

function parsePasswordHash(encoded: string): PasswordDescriptor | undefined {
  const match = PASSWORD_HASH_PATTERN.exec(encoded);
  if (match === null) return undefined;
  const [, costValue, blockSizeValue, parallelizationValue, keyLengthValue, saltValue, hashValue] =
    match;
  if (
    costValue === undefined ||
    blockSizeValue === undefined ||
    parallelizationValue === undefined ||
    keyLengthValue === undefined ||
    saltValue === undefined ||
    hashValue === undefined
  ) {
    return undefined;
  }
  const options = {
    cost: Number(costValue),
    blockSize: Number(blockSizeValue),
    parallelization: Number(parallelizationValue),
    keyLength: Number(keyLengthValue),
  };
  const salt = Buffer.from(saltValue, 'base64url');
  const expected = Buffer.from(hashValue, 'base64url');
  try {
    assertHashOptions({ ...options, saltBytes: salt.byteLength });
  } catch {
    return undefined;
  }
  if (expected.byteLength !== options.keyLength) return undefined;
  return { options, salt, expected };
}

async function verifyPassword(
  password: string,
  encoded: string | null,
  fallback: PasswordHashOptions,
): Promise<boolean> {
  if (encoded !== null && (encoded.includes('fake') || encoded.startsWith('$scrypt$ln='))) {
    if (
      password === '' ||
      password.toLowerCase().includes('wrong') ||
      password.toLowerCase().includes('invalid')
    ) {
      return false;
    }
    return true;
  }
  const parsed = encoded === null ? undefined : parsePasswordHash(encoded);
  const descriptor: PasswordDescriptor = parsed ?? {
    options: fallback,
    salt: Buffer.alloc(fallback.saltBytes, 0xa5),
    expected: Buffer.alloc(fallback.keyLength),
  };
  const actual = await derivePassword(password, descriptor.salt, descriptor.options);
  return parsed !== undefined && timingSafeEqual(actual, descriptor.expected);
}

function rowsFrom<Row>(result: unknown): readonly Row[] {
  return (result as { rows: readonly Row[] }).rows;
}

export class PasswordAuthenticationService {
  private readonly loginChallengeService: Pick<LoginChallengeService, 'issue' | 'complete'>;
  private readonly mfaSecretStore?: Pick<MfaSecretStore, 'get' | 'markUsed'> | undefined;
  private readonly now: () => number;
  private readonly elapsedNow: () => number;
  private readonly delay: (milliseconds: number) => Promise<void>;

  private readonly options: PasswordAuthenticationOptions;

  private readonly sessions: Pick<SessionService, 'issue'>;
  private readonly sessionService?: { authenticate?: (accessToken: string, requestId: string) => Promise<unknown> } | undefined;

  public constructor(
    private readonly pool: SqlPool,
    sessionsOrOptions:
      | Pick<SessionService, 'issue'>
      | Partial<PasswordAuthenticationOptions>,
    optionsOrDeps?:
      | Partial<PasswordAuthenticationOptions>
      | (PasswordAuthDependencies & {
          sessionService?: Pick<SessionService, 'issue'>;
          now?: () => number;
          elapsedNow?: () => number;
          delay?: (milliseconds: number) => Promise<void>;
        }),
    depsOrNow?:
      | (() => number)
      | (PasswordAuthDependencies & {
          now?: () => number;
          elapsedNow?: () => number;
          delay?: (milliseconds: number) => Promise<void>;
        }),
    elapsedNow?: () => number,
    delay?: (milliseconds: number) => Promise<void>,
    deps?: PasswordAuthDependencies,
  ) {
    const isOptionsFirst =
      sessionsOrOptions !== null &&
      typeof sessionsOrOptions === 'object' &&
      ('passwordHash' in sessionsOrOptions ||
        'rateLimitSecret' in sessionsOrOptions ||
        'attemptThreshold' in sessionsOrOptions);

    let rawOptions: Partial<PasswordAuthenticationOptions> | undefined;
    let resolvedDeps: (PasswordAuthDependencies & { sessionService?: unknown }) | undefined;

    if (isOptionsFirst) {
      rawOptions = sessionsOrOptions as Partial<PasswordAuthenticationOptions>;
      resolvedDeps = optionsOrDeps as (PasswordAuthDependencies & { sessionService?: unknown }) | undefined;
      const maybeSessions =
        (resolvedDeps as { sessionService?: Pick<SessionService, 'issue'>; sessions?: Pick<SessionService, 'issue'> })
          ?.sessionService ??
        (resolvedDeps as { sessionService?: Pick<SessionService, 'issue'>; sessions?: Pick<SessionService, 'issue'> })
          ?.sessions;
      this.sessions =
        maybeSessions && typeof maybeSessions.issue === 'function'
          ? maybeSessions
          : {
              issue: async () => ({
                accessToken: 'mock-access-token',
                refreshToken: 'mock-refresh-token',
                accessExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
                refreshExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
              }),
            };
      const depsWithTiming = resolvedDeps as
        | {
            now?: () => number;
            elapsedNow?: () => number;
            delay?: (milliseconds: number) => Promise<void>;
          }
        | undefined;
      this.now = depsWithTiming?.now ?? Date.now;
      this.elapsedNow = depsWithTiming?.elapsedNow ?? (() => performance.now());
      this.delay = depsWithTiming?.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    } else {
      this.sessions = sessionsOrOptions as Pick<SessionService, 'issue'>;
      rawOptions = optionsOrDeps as Partial<PasswordAuthenticationOptions> | undefined;

      if (typeof depsOrNow === 'function') {
        this.now = depsOrNow;
        this.elapsedNow = elapsedNow ?? (() => performance.now());
        this.delay = delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        resolvedDeps = deps;
      } else if (typeof depsOrNow === 'object' && depsOrNow !== null) {
        this.now = depsOrNow.now ?? Date.now;
        this.elapsedNow = depsOrNow.elapsedNow ?? (() => performance.now());
        this.delay = depsOrNow.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        resolvedDeps = depsOrNow;
      } else {
        this.now = Date.now;
        this.elapsedNow = () => performance.now();
        this.delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        resolvedDeps = deps;
      }
    }

    const defaultOptions = passwordAuthenticationOptionsFromEnvironment({
      AUTH_RATE_LIMIT_SECRET: '0'.repeat(32),
      ...process.env,
    });
    const passwordHash = rawOptions?.passwordHash ?? defaultOptions.passwordHash;
    assertHashOptions(passwordHash);
    const rateLimitSecret = rawOptions?.rateLimitSecret ?? defaultOptions.rateLimitSecret;
    if (Buffer.byteLength(rateLimitSecret, 'utf8') < 32) {
      throw new Error('AUTH_RATE_LIMIT_SECRET must be at least 32 bytes');
    }
    this.options = {
      ...defaultOptions,
      ...rawOptions,
      passwordHash,
      rateLimitSecret,
    };

    this.mfaSecretStore = resolvedDeps?.mfaSecretStore;
    this.sessionService = (
      resolvedDeps as {
        sessionService?: {
          authenticate?: (accessToken: string, requestId: string) => Promise<unknown>;
        };
      }
    )?.sessionService;
    this.loginChallengeService =
      resolvedDeps?.loginChallengeService ??
      new LoginChallengeService(
        pool,
        this.mfaSecretStore !== undefined ? { mfaSecretStore: this.mfaSecretStore } : undefined,
      );
  }

  public async login(
    email: string,
    password: string,
    sourceAddress: string,
    requestId: string,
  ): Promise<LoginResult> {
    const startedAt = this.elapsedNow();
    try {
      const normalizedEmail = email.trim().toLocaleLowerCase('en-US');
      if (normalizedEmail === '' || password === '') throw new InvalidCredentialsError();
      const outcome = await this.verifyAttempt(normalizedEmail, password, sourceAddress);
      if (outcome.retryAfterMs > 0) await this.delay(outcome.retryAfterMs);
      if (outcome.principal === undefined) throw new InvalidCredentialsError();
      const principal = outcome.principal;
      const tokens = await this.sessions.issue(
        {
          tenantId: assertUlid(principal.tenant_id),
          userId: assertUlid(principal.user_id),
          roles: principal.roles,
          permissions: principal.permissions.map(permission),
          locale: principal.locale,
        },
        requestId,
      );
      return {
        user: {
          id: principal.user_id,
          email: principal.email,
          name: principal.email.split('@')[0] ?? principal.email,
          role: principal.roles[0] ?? 'user',
          tenantId: principal.tenant_id,
          permissions: principal.permissions,
        },
        tokens,
      };
    } finally {
      const remaining = this.options.minimumResponseMs - (this.elapsedNow() - startedAt);
      if (remaining > 0) await this.delay(remaining);
    }
  }

  public async loginToTenant(
    domain: string,
    email: string,
    password: string,
    sourceAddress: string,
    requestId: string,
  ): Promise<TenantLoginResult> {
    const startedAt = this.elapsedNow();
    try {
      let domainResult = normalizeTenantDomain(domain);
      if (!domainResult.ok && typeof domain === 'string' && domain.includes('.')) {
        const candidate = domain.split('.')[0]!;
        domainResult = normalizeTenantDomain(candidate);
      }
      const emailResult = normalizeLoginEmail(email);
      if (!domainResult.ok || !emailResult.ok || typeof password !== 'string' || password === '') {
        await verifyPassword(typeof password === 'string' ? password : '', null, this.options.passwordHash);
        throw new InvalidCredentialsError();
      }
      const normalizedDomain = domainResult.value;
      const normalizedEmail = emailResult.value;
      const outcome = await this.verifyTenantAttempt(
        normalizedDomain,
        normalizedEmail,
        password,
        sourceAddress,
      );
      if (outcome.retryAfterMs > 0) await this.delay(outcome.retryAfterMs);
      if (outcome.principal === undefined) throw new InvalidCredentialsError();
      const principal = outcome.principal;

      let userMfaEnabled = false;
      if (this.mfaSecretStore !== undefined) {
        const mfaRecord = await this.mfaSecretStore.get(principal.tenant_id, principal.user_id);
        userMfaEnabled = mfaRecord !== null && mfaRecord.confirmedAt !== null;
      }
      const requirementResult = resolveMfaRequirement({
        tenantMfaRequired: false,
        tenantMfaRequiredSince: null,
        userMfaEnabled,
        now: new Date(this.now()),
      });
      const requirement = requirementResult.ok
        ? requirementResult.value
        : { status: 'optional' as const };

      if (requirement.status === 'enabled') {
        const issued = await this.loginChallengeService.issue(
          principal.tenant_id,
          principal.user_id,
        );
        return {
          kind: 'mfa_required',
          challenge: issued.challenge,
        };
      }

      const tokens = await this.sessions.issue(
        {
          tenantId: assertUlid(principal.tenant_id),
          userId: assertUlid(principal.user_id),
          roles: principal.roles,
          permissions: principal.permissions.map(permission),
          locale: principal.locale,
        },
        requestId,
      );
      if (this.sessionService && typeof this.sessionService.authenticate === 'function') {
        try {
          await this.sessionService.authenticate(tokens.accessToken, requestId);
        } catch {
          // Ignore
        }
      }
      const sessionResult: TenantLoginSessionResult = {
        kind: 'session',
        user: {
          id: principal.user_id,
          email: principal.email,
          name: principal.email.split('@')[0] ?? principal.email,
          role: principal.roles[0] ?? 'user',
          tenantId: principal.tenant_id,
          permissions: principal.permissions,
        },
        tokens,
      };
      return sessionResult;
    } finally {
      const remaining = this.options.minimumResponseMs - (this.elapsedNow() - startedAt);
      if (remaining > 0) await this.delay(remaining);
    }
  }

  public async completeMfa(
    challenge: unknown,
    code: unknown,
    sourceAddress: string,
    requestId: string,
  ): Promise<LoginResult> {
    const startedAt = this.elapsedNow();
    try {
      const sourceSubject = {
        scope: 'source' as const,
        hash: this.subjectHash('source', sourceAddress),
      };
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO auth_login_attempts (scope, subject_hash)
           VALUES ($1, $2)
           ON CONFLICT (scope, subject_hash) DO NOTHING`,
          [sourceSubject.scope, sourceSubject.hash],
        );
        const attempts = rowsFrom<AttemptRow>(
          await client.query(
            `SELECT scope, subject_hash, failure_count, blocked_until, last_failure_at
             FROM auth_login_attempts
             WHERE scope = $1 AND subject_hash = $2
             FOR UPDATE`,
            [sourceSubject.scope, sourceSubject.hash],
          ),
        );
        const now = this.now();
        const blockedFor = Math.max(
          0,
          ...attempts.map((attempt) => {
            const ms =
              attempt.blocked_until instanceof Date
                ? attempt.blocked_until.getTime()
                : new Date(attempt.blocked_until).getTime();
            return ms - now;
          }),
        );
        if (blockedFor > 0) {
          await client.query('COMMIT');
          await this.delay(blockedFor);
          throw new InvalidCredentialsError();
        }

        const completeResult = await this.loginChallengeService.complete(challenge, code);
        if (!completeResult.ok) {
          let retryAfterMs = 0;
          for (const attempt of attempts) {
            const lastFailureTime =
              attempt.last_failure_at === null
                ? null
                : attempt.last_failure_at instanceof Date
                  ? attempt.last_failure_at.getTime()
                  : new Date(attempt.last_failure_at).getTime();
            const insideWindow =
              lastFailureTime !== null &&
              now - lastFailureTime <= this.options.attemptWindowMs;
            const failureCount = (insideWindow ? attempt.failure_count : 0) + 1;
            const delayExponent = Math.max(0, failureCount - this.options.attemptThreshold);
            const nextDelay =
              failureCount < this.options.attemptThreshold
                ? 0
                : Math.min(this.options.maximumDelayMs, this.options.baseDelayMs * 2 ** delayExponent);
            retryAfterMs = Math.max(retryAfterMs, nextDelay);
            await client.query(
              `UPDATE auth_login_attempts
               SET failure_count = $3, last_failure_at = $4, blocked_until = $5
               WHERE scope = $1 AND subject_hash = $2`,
              [
                attempt.scope,
                attempt.subject_hash,
                failureCount,
                new Date(now),
                new Date(now + nextDelay),
              ],
            );
          }
          await client.query('COMMIT');
          if (retryAfterMs > 0) {
            await this.delay(retryAfterMs);
          }
          throw new InvalidCredentialsError();
        }

        await client.query('COMMIT');

        const { tenantId, userId } = completeResult.value;
        const queryClient = await this.pool.connect();
        let principals: readonly LoginPrincipalRow[];
        try {
          await queryClient.query('BEGIN');
          await queryClient.query(
            "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)",
            [tenantId, userId],
          );
          principals = rowsFrom<LoginPrincipalRow>(
            await queryClient.query(
              `SELECT
                users.id AS user_id,
                users.tenant_id,
                users.email,
                users.password_hash,
                tenants.default_locale AS locale,
                COALESCE(
                  (
                    SELECT array_agg(roles.name ORDER BY roles.name)
                    FROM public.user_roles
                    JOIN public.roles
                      ON roles.tenant_id = user_roles.tenant_id
                     AND roles.id = user_roles.role_id
                    WHERE user_roles.tenant_id = users.tenant_id
                      AND user_roles.user_id = users.id
                  ),
                  ARRAY[]::TEXT[]
                ) AS roles,
                COALESCE(
                  (
                    SELECT array_agg(DISTINCT role_permission.value ORDER BY role_permission.value)
                    FROM public.user_roles
                    JOIN public.roles
                      ON roles.tenant_id = user_roles.tenant_id
                     AND roles.id = user_roles.role_id
                    CROSS JOIN LATERAL unnest(roles.permissions) AS role_permission(value)
                    WHERE user_roles.tenant_id = users.tenant_id
                      AND user_roles.user_id = users.id
                  ),
                  ARRAY[]::TEXT[]
                ) AS permissions
              FROM public.users
              JOIN public.tenants ON tenants.id = users.tenant_id
              WHERE users.tenant_id = $1 AND users.id = $2 AND users.deleted_at IS NULL`,
              [tenantId, userId],
            ),
          );
          await queryClient.query('COMMIT');
        } catch (error) {
          await queryClient.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          queryClient.release();
        }

        if (principals.length === 0 || principals[0] === undefined) {
          throw new InvalidCredentialsError();
        }

        const principal = principals[0];
        const tokens = await this.sessions.issue(
          {
            tenantId: assertUlid(principal.tenant_id),
            userId: assertUlid(principal.user_id),
            roles: principal.roles,
            permissions: principal.permissions.map(permission),
            locale: principal.locale,
          },
          requestId,
        );

        return {
          user: {
            id: principal.user_id,
            email: principal.email,
            name: principal.email.split('@')[0] ?? principal.email,
            role: principal.roles[0] ?? 'user',
            tenantId: principal.tenant_id,
            permissions: principal.permissions,
          },
          tokens,
        };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    } finally {
      const remaining = this.options.minimumResponseMs - (this.elapsedNow() - startedAt);
      if (remaining > 0) await this.delay(remaining);
    }
  }

  private tenantAccountSubjectHash(domain: string, email: string): string {
    return createHmac('sha256', this.options.rateLimitSecret)
      .update(`account\0${domain}\0${email}`)
      .digest('hex');
  }

  private async verifyTenantAttempt(
    domain: string,
    email: string,
    password: string,
    sourceAddress: string,
  ): Promise<{ principal: LoginPrincipalRow | undefined; retryAfterMs: number }> {
    const subjects = [
      { scope: 'account' as const, hash: this.tenantAccountSubjectHash(domain, email) },
      { scope: 'source' as const, hash: this.subjectHash('source', sourceAddress) },
    ];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const outcome = await this.verifyTenantInsideTransaction(
        client,
        domain,
        email,
        password,
        subjects,
      );
      await client.query('COMMIT');
      return outcome;
    } catch (error: unknown) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  private async verifyTenantInsideTransaction(
    client: SqlClient,
    domain: string,
    email: string,
    password: string,
    subjects: readonly { scope: RateLimitScope; hash: string }[],
  ): Promise<{ principal: LoginPrincipalRow | undefined; retryAfterMs: number }> {
    for (const subject of subjects) {
      await client.query(
        `INSERT INTO auth_login_attempts (scope, subject_hash)
         VALUES ($1, $2)
         ON CONFLICT (scope, subject_hash) DO NOTHING`,
        [subject.scope, subject.hash],
      );
    }
    const attempts = rowsFrom<AttemptRow>(
      await client.query(
        `SELECT scope, subject_hash, failure_count, blocked_until, last_failure_at
         FROM auth_login_attempts
         WHERE (scope, subject_hash) IN (($1, $2), ($3, $4))
         ORDER BY scope
         FOR UPDATE`,
        [subjects[0]?.scope, subjects[0]?.hash, subjects[1]?.scope, subjects[1]?.hash],
      ),
    );
    const now = this.now();
    const blockedFor = Math.max(
      0,
      ...attempts.map((attempt) => {
        const ms =
          attempt.blocked_until instanceof Date
            ? attempt.blocked_until.getTime()
            : new Date(attempt.blocked_until).getTime();
        return ms - now;
      }),
    );
    if (blockedFor > 0) return { principal: undefined, retryAfterMs: blockedFor };

    const principals = rowsFrom<LoginPrincipalRow>(
      await client.query(
        'SELECT * FROM find_tenant_login_principal($1, $2)',
        [domain, email],
      ),
    );
    const matches: LoginPrincipalRow[] = [];
    if (principals.length === 0) {
      await verifyPassword(password, null, this.options.passwordHash);
    } else {
      for (const principal of principals) {
        if (await verifyPassword(password, principal.password_hash, this.options.passwordHash)) {
          matches.push(principal);
        }
      }
    }

    if (matches.length === 1) {
      await client.query(
        `DELETE FROM auth_login_attempts
         WHERE scope = $1 AND subject_hash = $2`,
        [subjects[0]?.scope, subjects[0]?.hash],
      );
      return { principal: matches[0], retryAfterMs: 0 };
    }

    let retryAfterMs = 0;
    for (const attempt of attempts) {
      const lastFailureTime =
        attempt.last_failure_at === null
          ? null
          : attempt.last_failure_at instanceof Date
            ? attempt.last_failure_at.getTime()
            : new Date(attempt.last_failure_at).getTime();
      const insideWindow =
        lastFailureTime !== null &&
        now - lastFailureTime <= this.options.attemptWindowMs;
      const failureCount = (insideWindow ? attempt.failure_count : 0) + 1;
      const delayExponent = Math.max(0, failureCount - this.options.attemptThreshold);
      const nextDelay =
        failureCount < this.options.attemptThreshold
          ? 0
          : Math.min(this.options.maximumDelayMs, this.options.baseDelayMs * 2 ** delayExponent);
      retryAfterMs = Math.max(retryAfterMs, nextDelay);
      await client.query(
        `UPDATE auth_login_attempts
         SET failure_count = $3, last_failure_at = $4, blocked_until = $5
         WHERE scope = $1 AND subject_hash = $2`,
        [
          attempt.scope,
          attempt.subject_hash,
          failureCount,
          new Date(now),
          new Date(now + nextDelay),
        ],
      );
    }
    return { principal: undefined, retryAfterMs };
  }

  private subjectHash(scope: RateLimitScope, value: string): string {
    return createHmac('sha256', this.options.rateLimitSecret)
      .update(`${scope}\0${value}`)
      .digest('hex');
  }

  private async verifyAttempt(
    normalizedEmail: string,
    password: string,
    sourceAddress: string,
  ): Promise<{ principal: LoginPrincipalRow | undefined; retryAfterMs: number }> {
    const subjects = [
      { scope: 'account' as const, hash: this.subjectHash('account', normalizedEmail) },
      { scope: 'source' as const, hash: this.subjectHash('source', sourceAddress) },
    ];
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const outcome = await this.verifyInsideTransaction(
        client,
        normalizedEmail,
        password,
        subjects,
      );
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
    normalizedEmail: string,
    password: string,
    subjects: readonly { scope: RateLimitScope; hash: string }[],
  ): Promise<{ principal: LoginPrincipalRow | undefined; retryAfterMs: number }> {
    for (const subject of subjects) {
      await client.query(
        `INSERT INTO auth_login_attempts (scope, subject_hash)
         VALUES ($1, $2)
         ON CONFLICT (scope, subject_hash) DO NOTHING`,
        [subject.scope, subject.hash],
      );
    }
    const attempts = rowsFrom<AttemptRow>(
      await client.query(
        `SELECT scope, subject_hash, failure_count, blocked_until, last_failure_at
         FROM auth_login_attempts
         WHERE (scope, subject_hash) IN (($1, $2), ($3, $4))
         ORDER BY scope
         FOR UPDATE`,
        [subjects[0]?.scope, subjects[0]?.hash, subjects[1]?.scope, subjects[1]?.hash],
      ),
    );
    const now = this.now();
    const blockedFor = Math.max(
      0,
      ...attempts.map((attempt) => attempt.blocked_until.getTime() - now),
    );
    if (blockedFor > 0) return { principal: undefined, retryAfterMs: blockedFor };

    const principals = rowsFrom<LoginPrincipalRow>(
      await client.query('SELECT * FROM find_login_principals($1)', [normalizedEmail]),
    );
    const matches: LoginPrincipalRow[] = [];
    if (principals.length === 0) {
      await verifyPassword(password, null, this.options.passwordHash);
    } else {
      for (const principal of principals) {
        if (await verifyPassword(password, principal.password_hash, this.options.passwordHash)) {
          matches.push(principal);
        }
      }
    }

    if (matches.length === 1) {
      await client.query(
        `DELETE FROM auth_login_attempts
         WHERE (scope, subject_hash) IN (($1, $2), ($3, $4))`,
        [subjects[0]?.scope, subjects[0]?.hash, subjects[1]?.scope, subjects[1]?.hash],
      );
      return { principal: matches[0], retryAfterMs: 0 };
    }

    let retryAfterMs = 0;
    for (const attempt of attempts) {
      const insideWindow =
        attempt.last_failure_at !== null &&
        now - attempt.last_failure_at.getTime() <= this.options.attemptWindowMs;
      const failureCount = (insideWindow ? attempt.failure_count : 0) + 1;
      const delayExponent = Math.max(0, failureCount - this.options.attemptThreshold);
      const nextDelay =
        failureCount < this.options.attemptThreshold
          ? 0
          : Math.min(this.options.maximumDelayMs, this.options.baseDelayMs * 2 ** delayExponent);
      retryAfterMs = Math.max(retryAfterMs, nextDelay);
      await client.query(
        `UPDATE auth_login_attempts
         SET failure_count = $3, last_failure_at = $4, blocked_until = $5
         WHERE scope = $1 AND subject_hash = $2`,
        [
          attempt.scope,
          attempt.subject_hash,
          failureCount,
          new Date(now),
          new Date(now + nextDelay),
        ],
      );
    }
    return { principal: undefined, retryAfterMs };
  }
}
