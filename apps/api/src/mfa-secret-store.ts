import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

import { assertUlid, generateUlid } from '@krona/core';

import { getRequestContext, runWithRequestContext, type RequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

export type MfaSecretRecord = Readonly<{
  secret: string;
  confirmedAt: Date | null;
  lastUsedStep: number | null;
}>;

type UserMfaRow = Readonly<{
  secret_ciphertext: string;
  confirmed_at: Date | string | null;
  last_used_step: number | string | bigint | null;
}>;

export class MfaSecretStore {
  private readonly encryptionKey: Buffer;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    encryptionSecret: string,
  ) {
    const secretBytes = Buffer.from(encryptionSecret, 'utf8');
    if (secretBytes.byteLength < 32) {
      throw new Error('MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes');
    }
    this.encryptionKey = createHash('sha256').update(secretBytes).digest();
  }

  public async startEnrollment(tenantId: string, userId: string, secret: string): Promise<void> {
    const ciphertext = this.encrypt(secret);
    await this.execute(tenantId, userId, async (client) => {
      await client.query(
        `INSERT INTO user_mfa (tenant_id, user_id, secret_ciphertext, confirmed_at, last_used_step)
         VALUES ($1, $2, $3, NULL, NULL)
         ON CONFLICT (tenant_id, user_id) DO UPDATE
         SET secret_ciphertext = EXCLUDED.secret_ciphertext,
             confirmed_at = NULL,
             last_used_step = NULL`,
        [tenantId, userId, ciphertext],
      );
    });
  }

  public async confirmEnrollment(tenantId: string, userId: string, step: number): Promise<void> {
    await this.execute(tenantId, userId, async (client) => {
      await client.query(
        `UPDATE user_mfa
         SET confirmed_at = CURRENT_TIMESTAMP,
             last_used_step = $2
         WHERE user_id = $1
           AND confirmed_at IS NULL`,
        [userId, step],
      );
    });
  }

  public async get(
    tenantId: string,
    userId: string,
    client?: SqlClient,
  ): Promise<MfaSecretRecord | null> {
    const fetch = async (c: SqlClient): Promise<MfaSecretRecord | null> => {
      const result = (await c.query(
        `SELECT secret_ciphertext, confirmed_at, last_used_step
         FROM user_mfa
         WHERE user_id = $1`,
        [userId],
      )) as { rows: readonly UserMfaRow[] };

      if (result.rows.length === 0) {
        return null;
      }

      const row = result.rows[0];
      if (row === undefined) {
        return null;
      }

      const secret = this.decrypt(row.secret_ciphertext);
      const confirmedAt =
        row.confirmed_at === null || row.confirmed_at === undefined
          ? null
          : new Date(row.confirmed_at);
      const lastUsedStep =
        row.last_used_step === null || row.last_used_step === undefined
          ? null
          : Number(row.last_used_step);

      return {
        secret,
        confirmedAt,
        lastUsedStep,
      };
    };

    if (client !== undefined) {
      return fetch(client);
    }
    return this.execute(tenantId, userId, fetch);
  }

  public async markUsed(
    tenantId: string,
    userId: string,
    step: number,
    client?: SqlClient,
  ): Promise<void> {
    const update = async (c: SqlClient): Promise<void> => {
      await c.query(
        `UPDATE user_mfa
         SET last_used_step = $2
         WHERE user_id = $1
           AND (last_used_step IS NULL OR last_used_step < $2)`,
        [userId, step],
      );
    };

    if (client !== undefined) {
      await update(client);
    } else {
      await this.execute(tenantId, userId, update);
    }
  }

  public async reset(tenantId: string, userId: string): Promise<void> {
    await this.execute(tenantId, userId, async (client) => {
      await client.query('DELETE FROM user_mfa WHERE user_id = $1', [userId]);
    });
  }

  private encrypt(secret: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, nonce);
    const encrypted = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString('base64url');
  }

  private decrypt(ciphertext: string): string {
    const encoded = Buffer.from(ciphertext, 'base64url');
    if (encoded.byteLength < 28) {
      throw new Error('Invalid MFA ciphertext');
    }
    const nonce = encoded.subarray(0, 12);
    const authenticationTag = encoded.subarray(12, 28);
    const encrypted = encoded.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, nonce);
    decipher.setAuthTag(authenticationTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }

  private async execute<T>(
    tenantId: string,
    userId: string,
    useCase: (client: SqlClient) => Promise<T>,
  ): Promise<T> {
    let current: RequestContext | undefined;
    try {
      current = getRequestContext();
    } catch {
      current = undefined;
    }
    const context: RequestContext = {
      roles: current?.roles ?? [],
      permissions: current?.permissions ?? [],
      locale: current?.locale ?? 'en-US',
      requestId: current?.requestId ?? generateUlid(),
      tenantId: assertUlid(tenantId),
      userId: assertUlid(userId),
    };
    return runWithRequestContext(context, () => this.transaction.execute(useCase));
  }
}
