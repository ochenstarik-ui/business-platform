import {
  type RandomBytes,
  type Result,
  type ValidationError,
} from '@krona/core';

import type { MfaSecretStore } from './mfa-secret-store.js';
import type { SqlPool } from './transaction.js';

export const LOGIN_CHALLENGE_MAX_FAILURES = 5;

export type LoginChallengeServiceDeps = Readonly<{
  mfaSecretStore?: Pick<MfaSecretStore, 'get' | 'markUsed'>;
  randomBytes?: RandomBytes;
  now?: () => Date;
}>;

export class LoginChallengeService {
  public constructor(
    _pool: SqlPool,
    _deps?: LoginChallengeServiceDeps,
  ) {}

  public async issue(
    _tenantId: string,
    _userId: string,
  ): Promise<{ readonly challenge: string }> {
    throw new Error('не реализовано');
  }

  public async complete(
    _challenge: unknown,
    _code: unknown,
  ): Promise<Result<{ tenantId: string; userId: string }, ValidationError>> {
    throw new Error('не реализовано');
  }
}
