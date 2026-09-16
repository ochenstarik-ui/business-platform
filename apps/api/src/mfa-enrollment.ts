import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  err,
  generateTotpSecret,
  ok,
  type RandomBytes,
  type Result,
  ValidationError,
  verifyTotp,
} from '@krona/core';

import type { MfaSecretStore } from './mfa-secret-store.js';

export class MfaEnrollmentService {
  private readonly store: MfaSecretStore;
  private readonly randomBytes: RandomBytes;
  private readonly now: () => Date;

  public constructor(
    store: MfaSecretStore,
    deps?: {
      readonly randomBytes?: RandomBytes;
      readonly now?: () => Date;
    },
  ) {
    this.store = store;
    this.randomBytes = deps?.randomBytes ?? ((size: number) => cryptoRandomBytes(size));
    this.now = deps?.now ?? (() => new Date());
  }

  public async start(
    tenantId: string,
    userId: string,
  ): Promise<{ readonly secret: string }> {
    const secret = generateTotpSecret(this.randomBytes);
    await this.store.startEnrollment(tenantId, userId, secret);
    return { secret };
  }

  public async confirm(
    tenantId: string,
    userId: string,
    code: unknown,
  ): Promise<Result<void, ValidationError>> {
    const record = await this.store.get(tenantId, userId);
    if (record === null || typeof record.secret !== 'string' || record.secret === '') {
      return err(new ValidationError({ field: 'mfa', reason: 'not_started' }));
    }

    if (record.confirmedAt !== null && record.confirmedAt !== undefined) {
      return err(new ValidationError({ field: 'mfa', reason: 'already_confirmed' }));
    }

    const verifyResult = verifyTotp({
      code,
      secret: record.secret,
      now: this.now(),
      lastUsedStep: record.lastUsedStep ?? null,
    });

    if (!verifyResult.ok) {
      return err(new ValidationError({ field: 'code', reason: 'invalid' }));
    }

    await this.store.confirmEnrollment(tenantId, userId, verifyResult.value.step);
    return ok(undefined);
  }
}
