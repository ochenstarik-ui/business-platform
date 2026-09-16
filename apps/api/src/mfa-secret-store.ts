import type { ApplicationTransaction, SqlClient } from './transaction.js';

export type MfaSecretRecord = Readonly<{
  secret: string;
  confirmedAt: Date | null;
  lastUsedStep: number | null;
}>;

export class MfaSecretStore {
  public constructor(
    transaction: ApplicationTransaction,
    encryptionSecret: string,
  ) {
    void transaction;
    void encryptionSecret;
  }

  public async startEnrollment(tenantId: string, userId: string, secret: string): Promise<void> {
    void tenantId;
    void userId;
    void secret;
    throw new Error('не реализовано');
  }

  public async confirmEnrollment(tenantId: string, userId: string, step: number): Promise<boolean> {
    void tenantId;
    void userId;
    void step;
    throw new Error('не реализовано');
  }

  public async get(
    tenantId: string,
    userId: string,
    client?: SqlClient,
  ): Promise<MfaSecretRecord | null> {
    void tenantId;
    void userId;
    void client;
    throw new Error('не реализовано');
  }

  public async markUsed(
    tenantId: string,
    userId: string,
    step: number,
    client?: SqlClient,
  ): Promise<void> {
    void tenantId;
    void userId;
    void step;
    void client;
    throw new Error('не реализовано');
  }

  public async reset(tenantId: string, userId: string): Promise<void> {
    void tenantId;
    void userId;
    throw new Error('не реализовано');
  }
}
