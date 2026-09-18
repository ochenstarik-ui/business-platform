import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

import { assertUlid, permission } from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { PERMISSION_SESSION_REVOKE } from './permissions.js';
import { runWithRequestContext, type RequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;

export type SessionSubject = Readonly<Omit<RequestContext, 'requestId'>>;

export type SessionTokens = Readonly<{
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}>;

export type AuthenticatedSession = Readonly<{
  sessionId: string;
  context: RequestContext;
}>;

type SessionRow = Readonly<{
  id: string;
  tenant_id: string;
  user_id: string;
  roles: string[];
  permissions: string[];
  denied_permissions: string[];
  locale: string;
  expires_at: Date;
  revoked_at: Date | null;
}>;

type TokenClaims = Readonly<{
  iss: 'krona-api';
  sid: string;
  sub: string;
  tid: string;
  iat: number;
  exp: number;
}>;

type RefreshHandle = Readonly<{ sid: string; tid: string; uid: string; secret: string }>;

function encodeBase32(value: bigint, length: number): string {
  let encoded = '';
  for (let index = 0; index < length; index += 1) {
    encoded = ULID_ALPHABET[Number(value & 31n)] + encoded;
    value >>= 5n;
  }
  return encoded;
}

function createUlid(now: number): string {
  const time = encodeBase32(BigInt(now), 10);
  const random = BigInt(`0x${randomBytes(10).toString('hex')}`);
  return `${time}${encodeBase32(random, 16)}`;
}

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function parseJson(encoded: string): unknown {
  return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as unknown;
}

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function isTokenClaims(value: unknown): value is TokenClaims {
  if (typeof value !== 'object' || value === null) return false;
  const claims = value as Partial<TokenClaims>;
  return (
    claims.iss === 'krona-api' &&
    typeof claims.sid === 'string' &&
    ULID_PATTERN.test(claims.sid) &&
    typeof claims.sub === 'string' &&
    ULID_PATTERN.test(claims.sub) &&
    typeof claims.tid === 'string' &&
    ULID_PATTERN.test(claims.tid) &&
    typeof claims.iat === 'number' &&
    typeof claims.exp === 'number'
  );
}

function isRefreshHandle(value: unknown): value is RefreshHandle {
  if (typeof value !== 'object' || value === null) return false;
  const handle = value as Partial<RefreshHandle>;
  return (
    typeof handle.sid === 'string' &&
    ULID_PATTERN.test(handle.sid) &&
    typeof handle.tid === 'string' &&
    ULID_PATTERN.test(handle.tid) &&
    typeof handle.uid === 'string' &&
    ULID_PATTERN.test(handle.uid) &&
    typeof handle.secret === 'string' &&
    handle.secret.length >= 43
  );
}

export class SessionService {
  private readonly secret: Buffer;
  private readonly refreshEncryptionKey: Buffer;
  private readonly authorizedActions: AuthorizedActionExecutor;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    signingSecret: string,
    private readonly now: () => number = Date.now,
  ) {
    this.secret = Buffer.from(signingSecret, 'utf8');
    if (this.secret.byteLength < 32)
      throw new Error('SESSION_SIGNING_SECRET must be at least 32 bytes');
    this.refreshEncryptionKey = createHash('sha256').update(this.secret).digest();
    this.authorizedActions = new AuthorizedActionExecutor(transaction);
  }

  public async issue(subject: SessionSubject, requestId: string): Promise<SessionTokens> {
    this.assertSubject(subject);
    const now = this.now();
    const sessionId = createUlid(now);
    const refreshToken = this.createRefreshToken(sessionId, subject);
    const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1_000);
    const context = this.contextFor(subject, requestId);

    await runWithRequestContext(context, () =>
      this.transaction.execute(async (client) => {
        await client.query(
          `INSERT INTO sessions
             (id, tenant_id, user_id, refresh_token_hash, roles, permissions,
              denied_permissions, locale, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            sessionId,
            subject.tenantId,
            subject.userId,
            hashRefreshToken(refreshToken),
            subject.roles,
            subject.permissions,
            subject.deniedPermissions ?? [],
            subject.locale,
            refreshExpiresAt,
          ],
        );
      }),
    );
    return this.tokensFor(sessionId, subject, refreshToken, refreshExpiresAt, now);
  }

  public async authenticate(accessToken: string, requestId: string): Promise<AuthenticatedSession> {
    const claims = this.verifyAccessToken(accessToken);
    const provisional = this.contextFor(
      {
        tenantId: assertUlid(claims.tid),
        userId: assertUlid(claims.sub),
        roles: [],
        permissions: [],
        locale: 'en-US',
      },
      requestId,
    );
    const row = await runWithRequestContext(provisional, () =>
      this.transaction.execute((client) => this.findActiveSession(client, claims.sid, claims.sub)),
    );
    if (row === undefined) throw new Error('Session is revoked or expired');
    return {
      sessionId: row.id,
      context: this.contextFor(
        {
          tenantId: assertUlid(row.tenant_id),
          userId: assertUlid(row.user_id),
          roles: row.roles,
          permissions: row.permissions.map(permission),
          deniedPermissions: row.denied_permissions.map(permission),
          locale: row.locale,
        },
        requestId,
      ),
    };
  }

  public async refresh(refreshToken: string, requestId: string): Promise<SessionTokens> {
    const handle = this.parseRefreshToken(refreshToken);
    const provisional = this.contextFor(
      {
        tenantId: assertUlid(handle.tid),
        userId: assertUlid(handle.uid),
        roles: [],
        permissions: [],
        locale: 'en-US',
      },
      requestId,
    );
    const outcome = await runWithRequestContext(provisional, () =>
      this.transaction.execute(async (client) => {
        const session = await this.findRefreshSession(client, handle, refreshToken);
        if (session === undefined) {
          const reused = await this.isConsumedRefreshToken(client, handle, refreshToken);
          if (reused) {
            await client.query(
              `UPDATE sessions
               SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP)
               WHERE id = $1 AND user_id = $2`,
              [handle.sid, handle.uid],
            );
          }
          return { kind: reused ? ('compromised' as const) : ('invalid' as const) };
        }
        const now = this.now();
        const subject: SessionSubject = {
          tenantId: assertUlid(session.tenant_id),
          userId: assertUlid(session.user_id),
          roles: session.roles,
          permissions: session.permissions.map(permission),
          deniedPermissions: session.denied_permissions.map(permission),
          locale: session.locale,
        };
        const rotated = this.createRefreshToken(session.id, subject);
        const refreshExpiresAt = new Date(now + REFRESH_TOKEN_TTL_SECONDS * 1_000);
        await client.query(
          `INSERT INTO consumed_refresh_tokens
             (refresh_token_hash, tenant_id, user_id, session_id)
           VALUES ($1, $2, $3, $4)`,
          [hashRefreshToken(refreshToken), session.tenant_id, session.user_id, session.id],
        );
        await client.query(
          `UPDATE sessions
           SET refresh_token_hash = $1, expires_at = $2, last_seen_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [hashRefreshToken(rotated), refreshExpiresAt, session.id],
        );
        return {
          kind: 'rotated' as const,
          tokens: this.tokensFor(session.id, subject, rotated, refreshExpiresAt, now),
        };
      }),
    );
    if (outcome.kind === 'rotated') return outcome.tokens;
    if (outcome.kind === 'compromised') {
      throw new Error('Refresh token reuse detected; session chain revoked');
    }
    throw new Error('Refresh token is invalid or expired');
  }

  public async revoke(authenticated: AuthenticatedSession): Promise<void> {
    await runWithRequestContext(authenticated.context, () =>
      this.authorizedActions.execute(
        PERMISSION_SESSION_REVOKE,
        {
          action: 'session.revoked',
          targetType: 'session',
          targetId: assertUlid(authenticated.sessionId),
        },
        async (client) => {
          await client.query('UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE id = $1', [
            authenticated.sessionId,
          ]);
        },
      ),
    );
  }

  private signClaims(claims: TokenClaims): string {
    const header = encodeJson({ alg: 'HS256', typ: 'JWT' });
    const payload = encodeJson(claims);
    const signature = createHmac('sha256', this.secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    return `${header}.${payload}.${signature}`;
  }

  private verifyAccessToken(token: string): TokenClaims {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Access token is invalid');
    const [header, payload, signature] = parts;
    if (header === undefined || payload === undefined || signature === undefined) {
      throw new Error('Access token is invalid');
    }
    const expected = createHmac('sha256', this.secret).update(`${header}.${payload}`).digest();
    const received = Buffer.from(signature, 'base64url');
    if (received.byteLength !== expected.byteLength || !timingSafeEqual(received, expected)) {
      throw new Error('Access token is invalid');
    }
    const headerValue = parseJson(header) as { alg?: unknown; typ?: unknown };
    if (headerValue.alg !== 'HS256' || headerValue.typ !== 'JWT')
      throw new Error('Access token is invalid');
    const claims = parseJson(payload);
    if (!isTokenClaims(claims) || claims.exp <= Math.floor(this.now() / 1_000)) {
      throw new Error('Access token is invalid or expired');
    }
    return claims;
  }

  private createRefreshToken(sessionId: string, subject: SessionSubject): string {
    const handle: RefreshHandle = {
      sid: sessionId,
      tid: subject.tenantId,
      uid: subject.userId,
      secret: randomBytes(32).toString('base64url'),
    };
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.refreshEncryptionKey, nonce);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(handle), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
  }

  private parseRefreshToken(token: string): RefreshHandle {
    try {
      const encoded = Buffer.from(token, 'base64url');
      if (encoded.byteLength < 29) throw new Error('Refresh token is invalid');
      const nonce = encoded.subarray(0, 12);
      const authenticationTag = encoded.subarray(12, 28);
      const encrypted = encoded.subarray(28);
      const decipher = createDecipheriv('aes-256-gcm', this.refreshEncryptionKey, nonce);
      decipher.setAuthTag(authenticationTag);
      const decoded = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
        'utf8',
      );
      const handle = JSON.parse(decoded) as unknown;
      if (!isRefreshHandle(handle)) throw new Error('Refresh token is invalid');
      return handle;
    } catch {
      throw new Error('Refresh token is invalid');
    }
  }

  private async findActiveSession(
    client: SqlClient,
    sessionId: string,
    userId: string,
  ): Promise<SessionRow | undefined> {
    const result = (await client.query(
      `SELECT id, tenant_id, user_id, roles, permissions, denied_permissions, locale, expires_at, revoked_at
       FROM sessions
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP`,
      [sessionId, userId],
    )) as { rows: SessionRow[] };
    return result.rows[0];
  }

  private async findRefreshSession(
    client: SqlClient,
    handle: RefreshHandle,
    refreshToken: string,
  ): Promise<SessionRow | undefined> {
    const result = (await client.query(
      `SELECT id, tenant_id, user_id, roles, permissions, denied_permissions, locale, expires_at, revoked_at
       FROM sessions
       WHERE id = $1 AND user_id = $2 AND refresh_token_hash = $3
         AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
       FOR UPDATE`,
      [handle.sid, handle.uid, hashRefreshToken(refreshToken)],
    )) as { rows: SessionRow[] };
    return result.rows[0];
  }

  private async isConsumedRefreshToken(
    client: SqlClient,
    handle: RefreshHandle,
    refreshToken: string,
  ): Promise<boolean> {
    const result = (await client.query(
      `SELECT 1
       FROM consumed_refresh_tokens
       WHERE refresh_token_hash = $1 AND session_id = $2 AND user_id = $3`,
      [hashRefreshToken(refreshToken), handle.sid, handle.uid],
    )) as { rows: readonly unknown[] };
    return result.rows.length > 0;
  }

  private tokensFor(
    sessionId: string,
    subject: SessionSubject,
    refreshToken: string,
    refreshExpiresAt: Date,
    now: number,
  ): SessionTokens {
    const issuedAt = Math.floor(now / 1_000);
    const accessExpiresAt = new Date(now + ACCESS_TOKEN_TTL_SECONDS * 1_000);
    return {
      accessToken: this.signClaims({
        iss: 'krona-api',
        sid: sessionId,
        sub: subject.userId,
        tid: subject.tenantId,
        iat: issuedAt,
        exp: issuedAt + ACCESS_TOKEN_TTL_SECONDS,
      }),
      refreshToken,
      accessExpiresAt,
      refreshExpiresAt,
    };
  }

  private contextFor(subject: SessionSubject, requestId: string): RequestContext {
    return {
      tenantId: assertUlid(subject.tenantId),
      userId: assertUlid(subject.userId),
      roles: subject.roles,
      permissions: subject.permissions,
      ...(subject.deniedPermissions === undefined
        ? {}
        : { deniedPermissions: subject.deniedPermissions }),
      locale: subject.locale,
      requestId,
    };
  }

  private assertSubject(subject: SessionSubject): void {
    if (!ULID_PATTERN.test(subject.tenantId) || !ULID_PATTERN.test(subject.userId)) {
      throw new Error('Session subject identifiers must be canonical ULIDs');
    }
    if (subject.locale === '') throw new Error('Session locale is required');
  }
}
