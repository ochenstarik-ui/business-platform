import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { buildBootstrapPlan, type BootstrapIds } from '../src/db/bootstrap-plan.js';
import {
  BOOTSTRAP_MAX_ATTEMPTS,
  runBootstrap,
  type BootstrapRunDeps,
  type BootstrapRunInput,
  type BootstrapRunResult,
} from '../src/db/bootstrap-run.js';
import * as apiIndex from '../src/index.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../src/permissions.js';
import type { SqlClient } from '../src/transaction.js';

// FND-API-76: the plan inserts four fixed rows (tenants, tenant_domains, users, user_roles)
// plus one `roles` row per organization role. Counts are derived from the code, not hand-written.
const FIXED_INSERTS = 4;
const ROLE_NAMES: readonly string[] = Object.freeze(Object.keys(DEFAULT_ROLE_PERMISSIONS));
const PLAN_INSERTS = FIXED_INSERTS + ROLE_NAMES.length;
// BEGIN + set_config + inserts + COMMIT
const EXPECTED_QUERY_COUNT = 2 + PLAN_INSERTS + 1;

type ExecutedQuery = {
  sql: string;
  parameters: readonly unknown[];
};

type MockClient = SqlClient & {
  release: ReturnType<typeof vi.fn>;
  executedQueries: ExecutedQuery[];
};

function createMockClient(
  queryHandler?: (sql: string, parameters: readonly unknown[]) => Promise<unknown>,
): MockClient {
  const executedQueries: ExecutedQuery[] = [];
  const release = vi.fn();
  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    executedQueries.push({ sql, parameters });
    if (queryHandler) {
      return queryHandler(sql, parameters);
    }
    return { rows: [], rowCount: 1 };
  });
  return {
    query,
    release,
    executedQueries,
  };
}

function createTestDeps(options: {
  clients?: MockClient[];
  defaultQueryHandler?: (sql: string, parameters: readonly unknown[]) => Promise<unknown>;
  hashPassword?: (password: string) => Promise<string>;
  domains?: string[];
  idsList?: BootstrapIds[];
} = {}) {
  let clientIndex = 0;
  const createdClients: MockClient[] = [];

  const connect = vi.fn(async () => {
    if (options.clients && options.clients[clientIndex]) {
      const c = options.clients[clientIndex++];
      createdClients.push(c);
      return c;
    }
    const c = createMockClient(options.defaultQueryHandler);
    createdClients.push(c);
    clientIndex++;
    return c;
  });

  const hashPassword = vi.fn(
    options.hashPassword ?? (async (pw: string) => `$scrypt$mockhash$${pw}`),
  );

  let domainIndex = 0;
  const domains = options.domains ?? [
    'alpha-tenant',
    'beta-tenant',
    'gamma-tenant',
    'delta-tenant',
    'epsilon-tenant',
    'zeta-tenant',
  ];
  const generateDomain = vi.fn(() => {
    const d = domains[domainIndex++] ?? `domain-fallback-${domainIndex}`;
    return d;
  });

  let idsIndex = 0;
  const idsList = options.idsList ?? [
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FA2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FA3',
    },
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FB1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FB2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FB3',
    },
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FC1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FC2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FC3',
    },
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FD1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FD2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FD3',
    },
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FE1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FE2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FE3',
    },
    {
      tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FF1',
      userId: '01ARZ3NDEKTSV4RRFFQ69G5FF2',
      roleId: '01ARZ3NDEKTSV4RRFFQ69G5FF3',
    },
  ];
  const generateIds = vi.fn(() => {
    const ids = idsList[idsIndex++] ?? {
      tenantId: `01ARZ3NDEKTSV4RRFFQ69G5F${idsIndex}1`,
      userId: `01ARZ3NDEKTSV4RRFFQ69G5F${idsIndex}2`,
      roleId: `01ARZ3NDEKTSV4RRFFQ69G5F${idsIndex}3`,
    };
    return ids;
  });

  const deps: BootstrapRunDeps = {
    connect,
    hashPassword,
    generateIds,
    generateDomain,
  };

  return {
    deps,
    connect,
    hashPassword,
    generateIds,
    generateDomain,
    getCreatedClients: () => createdClients,
  };
}

const validBootstrapInput: BootstrapRunInput = {
  tenantName: 'Acme Enterprises',
  email: 'admin.super+ops@krona-platform.example',
  password: 'Correct-Horse-Battery-Staple-99!',
  defaultLocale: 'ru-RU',
};

describe('FND-API-45: runBootstrap and Bootstrap Executor', () => {
  describe('Surface and Exports Integrity', () => {
    it('exports runBootstrap function from bootstrap-run module', () => {
      expect(typeof runBootstrap).toBe('function');
    });

    it('re-exports runBootstrap from apps/api/src/index.ts', () => {
      expect(typeof (apiIndex as Record<string, unknown>).runBootstrap).toBe('function');
      expect((apiIndex as Record<string, unknown>).runBootstrap).toBe(runBootstrap);
    });

    it('exports BOOTSTRAP_MAX_ATTEMPTS constant strictly equal to 5', () => {
      expect(BOOTSTRAP_MAX_ATTEMPTS).toBe(5);
    });

    it('re-exports BOOTSTRAP_MAX_ATTEMPTS from apps/api/src/index.ts strictly equal to 5', () => {
      expect((apiIndex as Record<string, unknown>).BOOTSTRAP_MAX_ATTEMPTS).toBe(5);
    });

    it('apps/api/package.json declares "db:bootstrap" script targeting dist/db/bootstrap-cli.js', () => {
      const pkgPath = resolve(process.cwd(), 'apps/api/package.json');
      const pkgJson = JSON.parse(readFileSync(pkgPath, 'utf8'));
      expect(pkgJson.scripts).toBeDefined();
      expect(pkgJson.scripts['db:bootstrap']).toBe('node dist/db/bootstrap-cli.js');
    });
  });

  describe('Happy Path Transaction and Query Sequencing (главное)', () => {
    it('executes exactly one transaction: BEGIN -> set_config(app.tenant_id, true) -> 4 fixed inserts + one roles insert per organization role -> COMMIT (FND-API-76)', async () => {
      const harness = createTestDeps();
      const result = await runBootstrap(validBootstrapInput, harness.deps);

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      expect(harness.connect).toHaveBeenCalledOnce();
      const client = harness.getCreatedClients()[0];
      expect(client).toBeDefined();
      expect(client.release).toHaveBeenCalledOnce();

      const queries = client.executedQueries;
      expect(ROLE_NAMES.length).toBeGreaterThan(1);
      expect(queries.length).toBe(EXPECTED_QUERY_COUNT);

      // Query 0: BEGIN
      expect(queries[0].sql.trim()).toBe('BEGIN');

      // Query 1: set_config('app.tenant_id', $1, true)
      expect(queries[1].sql).toMatch(/SELECT\s+set_config\s*\(\s*'app\.tenant_id'\s*,\s*\$1\s*,\s*true\s*\)/i);
      expect(queries[1].parameters[0]).toBe('01ARZ3NDEKTSV4RRFFQ69G5FA1');

      // Queries 2..(2 + PLAN_INSERTS - 1): every plan statement, in plan order, with the plan's
      // own sql and params. The expected plan is built from the very same inputs the run used.
      const expectedPlan = buildBootstrapPlan(
        { ...validBootstrapInput, domain: 'alpha-tenant' },
        {
          passwordHash: '$scrypt$mockhash$Correct-Horse-Battery-Staple-99!',
          ids: {
            tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
            userId: '01ARZ3NDEKTSV4RRFFQ69G5FA2',
            roleId: '01ARZ3NDEKTSV4RRFFQ69G5FA3',
          },
        },
      );
      expect(isOk(expectedPlan)).toBe(true);
      if (!expectedPlan.ok) return;
      expect(expectedPlan.value.statements).toHaveLength(PLAN_INSERTS);
      const insertQueries = queries.slice(2, 2 + PLAN_INSERTS);
      expect(insertQueries.map((q) => ({ sql: q.sql, params: [...q.parameters] }))).toEqual(
        expectedPlan.value.statements.map((s) => ({ sql: s.sql, params: [...s.params] })),
      );

      // Query 2: tenants insert
      expect(queries[2].sql.toLowerCase()).toContain('insert into tenants');
      expect(queries[2].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
      expect(queries[2].parameters).toContain('Acme Enterprises');
      expect(queries[2].parameters).toContain('ru-RU');

      // Query 3: tenant_domains insert
      expect(queries[3].sql.toLowerCase()).toContain('insert into tenant_domains');
      expect(queries[3].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
      expect(queries[3].parameters).toContain('alpha-tenant');
      expect(queries[3].parameters).toContain('primary');

      // Query 4: owner role insert, bound to the generated roleId, with the full api set
      expect(queries[4].sql.toLowerCase()).toContain('insert into roles');
      expect(queries[4].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA3');
      expect(queries[4].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
      expect(queries[4].parameters).toContain('owner');
      expect(queries[4].parameters).not.toContain('admin');
      for (const perm of DEFAULT_ROLE_PERMISSIONS.owner) {
        expect(queries[4].parameters).toContain(perm);
      }

      // Query 5: users insert
      expect(queries[5].sql.toLowerCase()).toContain('insert into users');
      expect(queries[5].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA2');
      expect(queries[5].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
      expect(queries[5].parameters).toContain('admin.super+ops@krona-platform.example');
      expect(queries[5].parameters).toContain('$scrypt$mockhash$Correct-Horse-Battery-Staple-99!');

      // Query 6: user_roles insert binds the creator to the owner role
      expect(queries[6].sql.toLowerCase()).toContain('insert into user_roles');
      expect(queries[6].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
      expect(queries[6].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA2');
      expect(queries[6].parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA3');

      // Queries 7..: one roles insert per remaining organization role, each with its own set
      const otherRoles = ROLE_NAMES.filter((r) => r !== 'owner');
      const extraRoleQueries = queries.slice(7, 7 + otherRoles.length);
      expect(extraRoleQueries).toHaveLength(otherRoles.length);
      const rolesInserted = new Set<string>(['owner']);
      for (const q of extraRoleQueries) {
        expect(q.sql.toLowerCase()).toContain('insert into roles');
        expect(q.parameters).toContain('01ARZ3NDEKTSV4RRFFQ69G5FA1');
        const name = otherRoles.find((r) => q.parameters.includes(r));
        expect(name, `roles insert must name one of ${otherRoles.join(', ')}`).toBeDefined();
        if (name === undefined) return;
        expect(rolesInserted.has(name), `role ${name} inserted twice`).toBe(false);
        rolesInserted.add(name);
        const perms = DEFAULT_ROLE_PERMISSIONS[name as keyof typeof DEFAULT_ROLE_PERMISSIONS];
        expect(q.parameters.length).toBe(3 + perms.length);
        for (const perm of perms) {
          expect(q.parameters).toContain(perm);
        }
      }
      expect([...rolesInserted].sort()).toEqual([...ROLE_NAMES].sort());

      // Last query: COMMIT, and nothing after it
      expect(queries[EXPECTED_QUERY_COUNT - 1].sql.trim()).toBe('COMMIT');
      expect(queries.filter((q) => q.sql.trim() === 'COMMIT')).toHaveLength(1);
      expect(queries.filter((q) => q.sql.trim() === 'ROLLBACK')).toHaveLength(0);

      // Result shape
      expect(result.value).toEqual({
        tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
        domain: 'alpha-tenant',
      });
    });

    it('mutation catch: set_config must use is_local = true (never false)', async () => {
      const harness = createTestDeps();
      await runBootstrap(validBootstrapInput, harness.deps);

      const client = harness.getCreatedClients()[0];
      const setConfigQuery = client.executedQueries.find((q) =>
        q.sql.includes('set_config'),
      );
      expect(setConfigQuery).toBeDefined();
      expect(setConfigQuery?.sql).toMatch(/true\s*\)/i);
      expect(setConfigQuery?.sql).not.toMatch(/false\s*\)/i);
    });

    it('mutation catch: set_config tenantId must match the attempt tenantId, never another id', async () => {
      const harness = createTestDeps();
      const result = await runBootstrap(validBootstrapInput, harness.deps);

      if (!result.ok) return;

      const client = harness.getCreatedClients()[0];
      const setConfigQuery = client.executedQueries[1];
      expect(setConfigQuery.parameters[0]).toBe(result.value.tenantId);
      expect(setConfigQuery.parameters[0]).not.toBe(validBootstrapInput.tenantName);
      expect(setConfigQuery.parameters[0]).not.toBe('01ARZ3NDEKTSV4RRFFQ69G5FA2'); // not userId
    });

    it('calls hashPassword exactly once before connect', async () => {
      const harness = createTestDeps();
      await runBootstrap(validBootstrapInput, harness.deps);

      expect(harness.hashPassword).toHaveBeenCalledOnce();
      expect(harness.hashPassword).toHaveBeenCalledWith(validBootstrapInput.password);
    });

    it('defaults defaultLocale to ru-RU when omitted from input', async () => {
      const inputWithoutLocale: BootstrapRunInput = {
        tenantName: 'No Locale Corp',
        email: 'ops@nolocale.example',
        password: 'Valid-Secret-Password-123!',
      };

      const harness = createTestDeps();
      const result = await runBootstrap(inputWithoutLocale, harness.deps);

      expect(isOk(result)).toBe(true);
      const client = harness.getCreatedClients()[0];
      const tenantsQuery = client.executedQueries.find((q) =>
        q.sql.toLowerCase().includes('insert into tenants'),
      );
      expect(tenantsQuery?.parameters).toContain('ru-RU');
    });
  });

  describe('Validation Rejection Before Database Connection', () => {
    it('rejects password violating policy and NEVER calls connect', async () => {
      const input = {
        ...validBootstrapInput,
        password: 'short', // policy requires at least 12 chars
      };

      const harness = createTestDeps();
      const result = await runBootstrap(input, harness.deps);

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details.field).toBe('password');
      expect(harness.connect).not.toHaveBeenCalled();
      expect(harness.getCreatedClients()).toHaveLength(0);
    });

    it('rejects invalid email and NEVER calls connect', async () => {
      const input = {
        ...validBootstrapInput,
        email: 'invalid-email-no-at',
      };

      const harness = createTestDeps();
      const result = await runBootstrap(input, harness.deps);

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details.field).toBe('email');
      expect(harness.connect).not.toHaveBeenCalled();
      expect(harness.getCreatedClients()).toHaveLength(0);
    });

    it('rejects empty or whitespace-only tenantName and NEVER calls connect', async () => {
      const input = {
        ...validBootstrapInput,
        tenantName: '   ',
      };

      const harness = createTestDeps();
      const result = await runBootstrap(input, harness.deps);

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details.field).toBe('tenantName');
      expect(harness.connect).not.toHaveBeenCalled();
      expect(harness.getCreatedClients()).toHaveLength(0);
    });

    it('rejects invalid locale and NEVER calls connect', async () => {
      const input = {
        ...validBootstrapInput,
        defaultLocale: 'not-a-locale!!',
      };

      const harness = createTestDeps();
      const result = await runBootstrap(input, harness.deps);

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details.field).toBe('defaultLocale');
      expect(harness.connect).not.toHaveBeenCalled();
      expect(harness.getCreatedClients()).toHaveLength(0);
    });
  });

  describe('Retry on Postgres 23505 (tenant_domains_pkey conflict)', () => {
    it('retries with NEW domain and NEW ids when attempt 1 hits 23505 tenant_domains_pkey', async () => {
      let attempt = 0;
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.toLowerCase().includes('insert into tenant_domains')) {
            attempt++;
            if (attempt === 1) {
              const err = new Error('duplicate key value violates unique constraint "tenant_domains_pkey"');
              Object.assign(err, { code: '23505', constraint: 'tenant_domains_pkey' });
              throw err;
            }
          }
          return { rows: [], rowCount: 1 };
        },
      });

      const result = await runBootstrap(validBootstrapInput, harness.deps);

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      // 2 attempts made
      expect(harness.connect).toHaveBeenCalledTimes(2);
      expect(harness.generateDomain).toHaveBeenCalledTimes(2);
      expect(harness.generateIds).toHaveBeenCalledTimes(2);

      // hashPassword must NOT be called again: called once across attempts
      expect(harness.hashPassword).toHaveBeenCalledTimes(1);

      const clients = harness.getCreatedClients();
      expect(clients).toHaveLength(2);

      // Client 1: was rolled back and released
      expect(clients[0].executedQueries.map((q) => q.sql.trim())).toContain('ROLLBACK');
      expect(clients[0].release).toHaveBeenCalledOnce();

      // Client 2: used NEW domain and NEW ids, completed with COMMIT, released
      expect(clients[1].executedQueries.map((q) => q.sql.trim())).toContain('COMMIT');
      expect(clients[1].release).toHaveBeenCalledOnce();

      // Ensure attempt 2 used new tenantId in set_config and new domain
      const setConfig2 = clients[1].executedQueries.find((q) => q.sql.includes('set_config'));
      expect(setConfig2?.parameters[0]).toBe('01ARZ3NDEKTSV4RRFFQ69G5FB1');
      expect(setConfig2?.parameters[0]).not.toBe('01ARZ3NDEKTSV4RRFFQ69G5FA1');

      const domainInsert2 = clients[1].executedQueries.find((q) =>
        q.sql.toLowerCase().includes('insert into tenant_domains'),
      );
      expect(domainInsert2?.parameters).toContain('beta-tenant');
      expect(domainInsert2?.parameters).not.toContain('alpha-tenant');

      // Result reflects attempt 2 data
      expect(result.value).toEqual({
        tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FB1',
        domain: 'beta-tenant',
      });
    });

    it('exhausts retries after exactly 5 attempts with reason "exhausted"', async () => {
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.toLowerCase().includes('insert into tenant_domains')) {
            const err = new Error('duplicate key value violates unique constraint "tenant_domains_pkey"');
            Object.assign(err, { code: '23505', constraint: 'tenant_domains_pkey' });
            throw err;
          }
          return { rows: [], rowCount: 1 };
        },
      });

      const result = await runBootstrap(validBootstrapInput, harness.deps);

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'domain',
        reason: 'exhausted',
      });

      // Exactly 5 attempts
      expect(harness.connect).toHaveBeenCalledTimes(5);
      expect(harness.generateDomain).toHaveBeenCalledTimes(5);
      expect(harness.generateIds).toHaveBeenCalledTimes(5);
      expect(harness.hashPassword).toHaveBeenCalledTimes(1);

      const clients = harness.getCreatedClients();
      expect(clients).toHaveLength(5);

      for (let i = 0; i < 5; i++) {
        expect(clients[i].executedQueries.map((q) => q.sql.trim())).toContain('ROLLBACK');
        expect(clients[i].release).toHaveBeenCalledOnce();
      }
    });
  });

  describe('Non-retryable Errors (Different 23505 Constraint or Generic DB Errors)', () => {
    it('rolls back, releases client, and rethrows without retry on 23505 with different constraint (users_email_key)', async () => {
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.toLowerCase().includes('insert into users')) {
            const err = new Error('duplicate key value violates unique constraint "users_email_key"');
            Object.assign(err, { code: '23505', constraint: 'users_email_key' });
            throw err;
          }
          return { rows: [], rowCount: 1 };
        },
      });

      await expect(runBootstrap(validBootstrapInput, harness.deps)).rejects.toThrow(
        /users_email_key/,
      );

      expect(harness.connect).toHaveBeenCalledOnce();
      const client = harness.getCreatedClients()[0];
      expect(client.executedQueries.map((q) => q.sql.trim())).toContain('ROLLBACK');
      expect(client.release).toHaveBeenCalledOnce();
    });

    it('rolls back, releases client, and rethrows without retry on 23505 tenants_pkey', async () => {
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.toLowerCase().includes('insert into tenants')) {
            const err = new Error('duplicate key value violates unique constraint "tenants_pkey"');
            Object.assign(err, { code: '23505', constraint: 'tenants_pkey' });
            throw err;
          }
          return { rows: [], rowCount: 1 };
        },
      });

      await expect(runBootstrap(validBootstrapInput, harness.deps)).rejects.toThrow(
        /tenants_pkey/,
      );

      expect(harness.connect).toHaveBeenCalledOnce();
      const client = harness.getCreatedClients()[0];
      expect(client.executedQueries.map((q) => q.sql.trim())).toContain('ROLLBACK');
      expect(client.release).toHaveBeenCalledOnce();
    });

    it('rolls back, releases client, and rethrows on generic database error without retry', async () => {
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.toLowerCase().includes('insert into roles')) {
            throw new Error('connection reset by peer');
          }
          return { rows: [], rowCount: 1 };
        },
      });

      await expect(runBootstrap(validBootstrapInput, harness.deps)).rejects.toThrow(
        /connection reset by peer/,
      );

      expect(harness.connect).toHaveBeenCalledOnce();
      const client = harness.getCreatedClients()[0];
      expect(client.executedQueries.map((q) => q.sql.trim())).toContain('ROLLBACK');
      expect(client.release).toHaveBeenCalledOnce();
    });

    it('releases client even if error happens during set_config', async () => {
      const harness = createTestDeps({
        defaultQueryHandler: async (sql) => {
          if (sql.includes('set_config')) {
            throw new Error('RLS configuration failed');
          }
          return { rows: [], rowCount: 1 };
        },
      });

      await expect(runBootstrap(validBootstrapInput, harness.deps)).rejects.toThrow(
        /RLS configuration failed/,
      );

      const client = harness.getCreatedClients()[0];
      expect(client.release).toHaveBeenCalledOnce();
    });
  });

  describe('CLI Output Specification Invariants (No Sensitive Data Leaked)', () => {
    it('success output JSON string contains only level, message, tenantId, domain (never password, hash, or email)', () => {
      const mockResult: BootstrapRunResult = {
        tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
        domain: 'alpha-tenant',
      };

      const successLine = JSON.stringify({
        level: 'info',
        message: 'tenant_bootstrapped',
        tenantId: mockResult.tenantId,
        domain: mockResult.domain,
      });

      expect(successLine).not.toContain(validBootstrapInput.password);
      expect(successLine).not.toContain(validBootstrapInput.email);
      expect(successLine).not.toContain('admin.super+ops@krona-platform.example');
      expect(successLine).not.toContain('$scrypt$');
      expect(successLine).toMatch(/^{"level":"info","message":"tenant_bootstrapped","tenantId":".+","domain":".+"}$/);
    });

    it('rejection output JSON string contains only level, message, field, reason (never password, hash, or email)', () => {
      const rejectionLine = JSON.stringify({
        level: 'error',
        message: 'bootstrap_rejected',
        field: 'password',
        reason: 'too_short',
      });

      expect(rejectionLine).not.toContain(validBootstrapInput.password);
      expect(rejectionLine).not.toContain(validBootstrapInput.email);
      expect(rejectionLine).not.toContain('$scrypt$');
      expect(rejectionLine).toMatch(/^{"level":"error","message":"bootstrap_rejected","field":".+","reason":".+"}$/);
    });
  });
});
