import { describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';

import { SessionService, type SessionSubject } from '../src/session.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

type StoredSession = {
  id: string;
  tenant_id: string;
  user_id: string;
  refresh_token_hash: string;
  roles: string[];
  permissions: string[];
  denied_permissions: string[];
  locale: string;
  expires_at: Date;
  revoked_at: Date | null;
};

function sessionHarness(now = 1_750_000_000_000): {
  service: SessionService;
  connect: ReturnType<typeof vi.fn>;
} {
  const sessions = new Map<string, StoredSession>();
  const consumedRefreshTokens = new Set<string>();
  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    if (sql.includes('INSERT INTO sessions')) {
      sessions.set(parameters[0] as string, {
        id: parameters[0] as string,
        tenant_id: parameters[1] as string,
        user_id: parameters[2] as string,
        refresh_token_hash: parameters[3] as string,
        roles: [...(parameters[4] as string[])],
        permissions: [...(parameters[5] as string[])],
        denied_permissions: [...(parameters[6] as string[])],
        locale: parameters[7] as string,
        expires_at: parameters[8] as Date,
        revoked_at: null,
      });
    }
    if (sql.includes('INSERT INTO consumed_refresh_tokens')) {
      consumedRefreshTokens.add(parameters[0] as string);
    }
    if (sql.includes('FROM consumed_refresh_tokens')) {
      const consumed = consumedRefreshTokens.has(parameters[0] as string);
      return { rows: consumed ? [{ '?column?': 1 }] : [], rowCount: consumed ? 1 : 0 };
    }
    if (sql.includes('FROM sessions')) {
      const session = sessions.get(parameters[0] as string);
      const matchesHash =
        !sql.includes('refresh_token_hash') || session?.refresh_token_hash === parameters[2];
      const active = session !== undefined && session.revoked_at === null && matchesHash;
      return { rows: active ? [session] : [], rowCount: active ? 1 : 0 };
    }
    if (sql.includes('SET refresh_token_hash')) {
      const session = sessions.get(parameters[2] as string);
      if (session !== undefined) {
        session.refresh_token_hash = parameters[0] as string;
        session.expires_at = parameters[1] as Date;
      }
    }
    if (sql.includes('SET revoked_at')) {
      const session = sessions.get(parameters[0] as string);
      if (session !== undefined) session.revoked_at = new Date(now);
    }
    return { rows: [], rowCount: null };
  });
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  return {
    service: new SessionService(
      new ApplicationTransaction({ connect }),
      'test-signing-secret-that-is-at-least-thirty-two-bytes',
      () => now,
    ),
    connect,
  };
}

const subject: SessionSubject = {
  tenantId: assertUlid('01J00000000000000000000000'),
  userId: assertUlid('01J00000000000000000000001'),
  roles: ['owner'],
  permissions: [permission('session:revoke')],
  locale: 'ru-RU',
};

describe('SessionService', () => {
  it('issues, verifies, rotates, and revokes sessions', async () => {
    const { service } = sessionHarness();
    const issued = await service.issue(subject, '01J00000000000000000000002');
    expect(issued.accessExpiresAt.getTime() - 1_750_000_000_000).toBe(15 * 60 * 1_000);
    expect(issued.refreshExpiresAt.getTime() - 1_750_000_000_000).toBe(30 * 24 * 60 * 60 * 1_000);

    const authenticated = await service.authenticate(
      issued.accessToken,
      '01J00000000000000000000003',
    );
    expect(authenticated.context).toMatchObject(subject);

    const refreshed = await service.refresh(issued.refreshToken, '01J00000000000000000000004');
    expect(refreshed.refreshToken).not.toBe(issued.refreshToken);

    await service.revoke(authenticated);
    await expect(
      service.authenticate(refreshed.accessToken, '01J00000000000000000000005'),
    ).rejects.toThrow('revoked or expired');
  });

  it('rejects a malformed access token before opening a database transaction', async () => {
    const { service, connect } = sessionHarness();
    await expect(service.authenticate('not-a-token', 'request-id')).rejects.toThrow('invalid');
    await expect(service.refresh('not-a-token', 'request-id')).rejects.toThrow('invalid');
    expect(connect).not.toHaveBeenCalled();
  });

  it('revokes the session chain when a consumed refresh token is reused', async () => {
    const { service } = sessionHarness();
    const issued = await service.issue(subject, '01J00000000000000000000002');
    const rotated = await service.refresh(issued.refreshToken, '01J00000000000000000000003');

    await expect(
      service.refresh(issued.refreshToken, '01J00000000000000000000004'),
    ).rejects.toThrow('reuse detected');
    await expect(
      service.refresh(rotated.refreshToken, '01J00000000000000000000005'),
    ).rejects.toThrow('invalid or expired');
  });
});
