import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  assertUlid,
  err,
  generateUlid,
  hashOneTimeSecret,
  issueOneTimeSecret,
  ok,
  type RandomBytes,
  type Result,
  ValidationError,
  verifyTotp,
} from '@krona/core';

import { ApplicationTransaction, type SqlClient, type SqlPool } from './transaction.js';
import { MfaSecretStore } from './mfa-secret-store.js';

export const LOGIN_CHALLENGE_MAX_FAILURES = 5;
export const LOGIN_FLOW_TTL_MS = 10 * 60 * 1000;

export type LoginFlowState =
  | 'awaiting_password'
  | 'awaiting_mfa'
  | 'awaiting_enrollment'
  | 'authenticated'
  | 'failed'
  | 'expired';

export type LoginFlowEvent =
  | 'password_accepted'
  | 'password_rejected'
  | 'mfa_accepted'
  | 'mfa_rejected'
  | 'enrollment_completed'
  | 'expire';

export type LoginChallengeRecord = Readonly<{
  id: string;
  tenantId: string;
  userId: string;
  expiresAt: Date;
  consumedAt: Date | null;
  failureCount: number;
}>;

type LoginChallengeRow = Readonly<{
  id: string;
  tenant_id: string;
  user_id: string;
  expires_at: Date | string;
  consumed_at: Date | string | null;
  failure_count: number | string;
}>;

export type LoginChallengeServiceDeps = Readonly<{
  mfaSecretStore?: Pick<MfaSecretStore, 'get' | 'markUsed'> | undefined;
  randomBytes?: RandomBytes | undefined;
  now?: (() => Date) | undefined;
}>;

export class LoginChallengeService {
  private readonly pool: SqlPool;
  private readonly mfaSecretStore: Pick<MfaSecretStore, 'get' | 'markUsed'>;
  private readonly randomBytes: RandomBytes;
  private readonly now: () => Date;

  public constructor(
    pool: SqlPool,
    deps?: LoginChallengeServiceDeps,
  ) {
    this.pool = pool;
    this.randomBytes = deps?.randomBytes ?? ((size: number) => cryptoRandomBytes(size));
    this.now = deps?.now ?? (() => new Date());
    this.mfaSecretStore =
      deps?.mfaSecretStore ??
      new MfaSecretStore(
        new ApplicationTransaction(pool),
        process.env.MFA_SECRET_ENCRYPTION_KEY &&
          Buffer.byteLength(process.env.MFA_SECRET_ENCRYPTION_KEY, 'utf8') >= 32
          ? process.env.MFA_SECRET_ENCRYPTION_KEY
          : '0'.repeat(32),
      );
  }

  public async issue(
    tenantId: string,
    userId: string,
  ): Promise<{ readonly challenge: string }> {
    assertUlid(tenantId);
    assertUlid(userId);
    const issued = issueOneTimeSecret(this.randomBytes);
    const now = this.now();
    const expiresAt = new Date(now.getTime() + LOGIN_FLOW_TTL_MS);
    const id = generateUlid(now.getTime());

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)",
        [tenantId, userId],
      );
      await client.query(
        `INSERT INTO login_challenges (id, tenant_id, user_id, secret_hash, created_at, expires_at, failure_count)
         VALUES ($1, $2, $3, $4, $5, $6, 0)`,
        [id, tenantId, userId, issued.secretHash, now, expiresAt],
      );
      await client.query('COMMIT');
      return { challenge: issued.secret };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  public async complete(
    challenge: unknown,
    code: unknown,
  ): Promise<Result<{ tenantId: string; userId: string }, ValidationError>> {
    const hashResult = hashOneTimeSecret(challenge);
    if (!hashResult.ok) {
      return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
    }
    const secretHash = hashResult.value;

    const client = await this.pool.connect();
    let rows: readonly LoginChallengeRow[];
    try {
      const result = (await client.query(
        `SELECT id, tenant_id, user_id, expires_at, consumed_at, failure_count
         FROM find_login_challenge($1)`,
        [secretHash],
      )) as { rows?: readonly LoginChallengeRow[] };
      rows = result?.rows ?? [];
    } finally {
      client.release();
    }

    if (rows.length === 0 || rows[0] === undefined) {
      return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
    }

    const row = rows[0];
    const consumedAt = row.consumed_at ? new Date(row.consumed_at) : null;
    const expiresAt = new Date(row.expires_at);
    const failureCount = Number(row.failure_count);
    const now = this.now();

    if (
      consumedAt !== null ||
      now.getTime() >= expiresAt.getTime() ||
      failureCount >= LOGIN_CHALLENGE_MAX_FAILURES
    ) {
      return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
    }

    const mfaRecord = await this.mfaSecretStore.get(row.tenant_id, row.user_id);
    if (
      mfaRecord === null ||
      mfaRecord.confirmedAt === null ||
      mfaRecord.confirmedAt === undefined
    ) {
      return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
    }

    const verifyResult = verifyTotp({
      code,
      secret: mfaRecord.secret,
      now,
      lastUsedStep: mfaRecord.lastUsedStep ?? null,
    });

    if (!verifyResult.ok) {
      const updateClient = await this.pool.connect();
      try {
        await updateClient.query('BEGIN');
        await updateClient.query(
          "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)",
          [row.tenant_id, row.user_id],
        );
        await updateClient.query(
          `UPDATE login_challenges
           SET failure_count = failure_count + 1
           WHERE id = $1`,
          [row.id],
        );
        await updateClient.query('COMMIT');
      } catch (error) {
        await updateClient.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        updateClient.release();
      }
      return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
    }

    const txClient = await this.pool.connect();
    try {
      await txClient.query('BEGIN');
      await txClient.query(
        "SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)",
        [row.tenant_id, row.user_id],
      );
      const updateResult = (await txClient.query(
        `UPDATE login_challenges
         SET consumed_at = CURRENT_TIMESTAMP
         WHERE id = $1 AND consumed_at IS NULL`,
        [row.id],
      )) as { rowCount?: number; rows?: readonly unknown[] };
      const rowCount =
        typeof updateResult?.rowCount === 'number'
          ? updateResult.rowCount
          : Array.isArray(updateResult?.rows)
            ? updateResult.rows.length
            : 1;
      if (rowCount === 0) {
        await txClient.query('ROLLBACK');
        return err(new ValidationError({ field: 'challenge', reason: 'invalid' }));
      }

      if (this.mfaSecretStore.markUsed.length >= 4) {
        await (this.mfaSecretStore.markUsed as (
          tenantId: string,
          userId: string,
          step: number,
          client: SqlClient,
        ) => Promise<void>)(row.tenant_id, row.user_id, verifyResult.value.step, txClient);
      } else {
        await this.mfaSecretStore.markUsed(row.tenant_id, row.user_id, verifyResult.value.step);
      }

      await txClient.query('COMMIT');
      return ok({ tenantId: row.tenant_id, userId: row.user_id });
    } catch (error) {
      await txClient.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      txClient.release();
    }
  }
}
