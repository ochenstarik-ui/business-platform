import type { Result, ValidationError } from '@krona/core';
import type { SqlClient } from '../transaction.js';
import type { BootstrapIds } from './bootstrap-plan.js';

export type BootstrapRunInput = Readonly<{
  tenantName: string;
  email: string;
  password: string;
  defaultLocale?: string;
}>;

export type BootstrapRunDeps = Readonly<{
  connect: () => Promise<SqlClient & { release(): void }>;
  hashPassword: (password: string) => Promise<string>;
  generateIds: () => BootstrapIds;
  generateDomain: () => string;
}>;

export type BootstrapRunResult = Readonly<{ tenantId: string; domain: string }>;

export const BOOTSTRAP_MAX_ATTEMPTS = 5;

export async function runBootstrap(
  _input: BootstrapRunInput,
  _deps: BootstrapRunDeps,
): Promise<Result<BootstrapRunResult, ValidationError>> {
  throw new Error('не реализовано');
}
