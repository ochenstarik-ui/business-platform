import type { SqlPool } from './transaction.js';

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

export type TenantDomainLookupDeps = {
  now?: () => number;
  delay?: (milliseconds: number) => Promise<void>;
  elapsedNow?: () => number;
};

export class TenantDomainLookupService {
  public constructor(
    pool: SqlPool,
    options: TenantDomainLookupOptions,
    deps?: TenantDomainLookupDeps,
  ) {
    void pool;
    void options;
    void deps;
  }

  public async lookup(
    candidate: unknown,
    sourceAddress: string,
  ): Promise<TenantDomainLookupResult> {
    void candidate;
    void sourceAddress;
    throw new Error('не реализовано');
  }
}
