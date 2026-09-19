import {
  err,
  ok,
  type Result,
  ValidationError,
} from '@krona/core';
import type { SqlClient } from '../transaction.js';
import {
  buildBootstrapPlan,
  type BootstrapIds,
} from './bootstrap-plan.js';
import { seedBaseDirectories } from '../base-directories.js';

export type BootstrapRunInput = Readonly<{
  tenantName: string;
  email: string;
  password: string;
  defaultLocale?: string;
  seedDirectories?: boolean;
}>;

export type BootstrapRunDeps = Readonly<{
  connect: () => Promise<SqlClient & { release(): void }>;
  hashPassword: (password: string) => Promise<string>;
  generateIds: () => BootstrapIds;
  generateDomain: () => string;
}>;

export type BootstrapRunResult = Readonly<{ tenantId: string; domain: string }>;

export const BOOTSTRAP_MAX_ATTEMPTS = 5;

function isTenantDomainConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const rec = error as Record<string, unknown>;
  const code = typeof rec.code === 'string' || typeof rec.code === 'number' ? String(rec.code) : '';
  if (code !== '23505') {
    return false;
  }
  if (typeof rec.constraint === 'string') {
    return rec.constraint === 'tenant_domains_pkey';
  }
  if (typeof rec.message === 'string') {
    return rec.message.includes('tenant_domains_pkey');
  }
  return false;
}

export async function runBootstrap(
  input: BootstrapRunInput,
  deps: BootstrapRunDeps,
): Promise<Result<BootstrapRunResult, ValidationError>> {
  const passwordHash = await deps.hashPassword(input.password);

  for (let attempt = 0; attempt < BOOTSTRAP_MAX_ATTEMPTS; attempt++) {
    const ids = deps.generateIds();
    const domain = deps.generateDomain();

    const planResult = buildBootstrapPlan(
      {
        tenantName: input.tenantName,
        domain,
        email: input.email,
        password: input.password,
        defaultLocale: input.defaultLocale,
      },
      {
        passwordHash,
        ids,
      },
    );

    if (!planResult.ok) {
      return planResult;
    }

    const plan = planResult.value;
    const client = await deps.connect();

    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [plan.ids.tenantId]);

      for (const stmt of plan.statements) {
        await client.query(stmt.sql, stmt.params);
      }

      if (input.seedDirectories === true) {
        await seedBaseDirectories(client, plan.ids.tenantId);
      }

      await client.query('COMMIT');
      return ok(
        Object.freeze({
          tenantId: plan.ids.tenantId,
          domain,
        }),
      );
    } catch (error: unknown) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Rollback failure is ignored to preserve original error or retry
      }

      if (isTenantDomainConflict(error)) {
        continue;
      }

      throw error;
    } finally {
      client.release();
    }
  }

  return err(new ValidationError(Object.freeze({ field: 'domain', reason: 'exhausted' })));
}
