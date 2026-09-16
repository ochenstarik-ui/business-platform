import type { RandomBytes, Result, ValidationError } from '@krona/core';

import type { MfaSecretStore } from './mfa-secret-store.js';

export class MfaEnrollmentService {
  public constructor(
    store: MfaSecretStore,
    deps?: {
      readonly randomBytes?: RandomBytes;
      readonly now?: () => Date;
    },
  ) {
    void store;
    void deps;
  }

  public async start(
    tenantId: string,
    userId: string,
  ): Promise<{ readonly secret: string }> {
    void tenantId;
    void userId;
    throw new Error('не реализовано');
  }

  public async confirm(
    tenantId: string,
    userId: string,
    code: unknown,
  ): Promise<Result<void, ValidationError>> {
    void tenantId;
    void userId;
    void code;
    throw new Error('не реализовано');
  }
}
