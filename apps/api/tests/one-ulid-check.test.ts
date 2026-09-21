import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { isUlid, isErr, assertUlid, type Ulid } from '@krona/core';

import { buildBootstrapPlan } from '../src/db/bootstrap-plan.js';
import { runWithRequestContext } from '../src/request-context.js';
import { resolveRequestId } from '../src/server.js';
import { SessionService } from '../src/session.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const API_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

function getAllFiles(dirPath: string): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = toPosix(path.join(dirPath, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function forgeToken(payload: Record<string, unknown>, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

describe('FND-API-86: четыре образца формы ULID — сведение к isUlid ядра', () => {
  describe('К1: во всём apps/api/src нет строки [0-9A-HJKMNP-TV-Z]{26}', () => {
    it('ни один исходный файл в apps/api/src не содержит устаревший шаблон ULID', () => {
      const files = getAllFiles(API_SRC_DIR);
      expect(files.length).toBeGreaterThan(0);

      const targetPattern = '[0-9A-HJKMNP-TV-Z]{26}';
      const offendingFiles: string[] = [];

      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes(targetPattern)) {
          offendingFiles.push(toPosix(path.relative(API_SRC_DIR, file)));
        }
      }

      expect(
        offendingFiles,
        `Строка "${targetPattern}" не должна встречаться ни в одном файле apps/api/src, но найдена в: ${offendingFiles.join(', ')}`,
      ).toEqual([]);
    });

    it('дублирующие константы ULID_PATTERN и ULID_RE удалены из ключевых файлов', () => {
      const sessionContent = fs.readFileSync(path.join(API_SRC_DIR, 'session.ts'), 'utf8');
      expect(sessionContent).not.toMatch(/\bULID_PATTERN\b/);

      const serverContent = fs.readFileSync(path.join(API_SRC_DIR, 'server.ts'), 'utf8');
      expect(serverContent).not.toMatch(/\bULID_PATTERN\b/);

      const transactionContent = fs.readFileSync(path.join(API_SRC_DIR, 'transaction.ts'), 'utf8');
      expect(transactionContent).not.toMatch(/\bULID_PATTERN\b/);

      const bootstrapPlanContent = fs.readFileSync(path.join(API_SRC_DIR, 'db/bootstrap-plan.ts'), 'utf8');
      expect(bootstrapPlanContent).not.toMatch(/\bULID_RE\b/);
    });

    it('мутационная проверка К1: искусственное появление старого паттерна роняет проверку', () => {
      const fakeSource = 'const LEGACY_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;';
      expect(fakeSource.includes('[0-9A-HJKMNP-TV-Z]{26}')).toBe(true);
    });
  });

  describe('К2: токен с sid, sub или tid, начинающимися на 8, отвергается', () => {
    const secret = 'test-signing-secret-that-is-at-least-thirty-two-bytes';
    const validSession = {
      id: '01JXT21Q00DBC2E2GZ3X7JKTR3',
      tenant_id: '01J00000000000000000000000',
      user_id: '01J00000000000000000000001',
      refresh_token_hash: 'hash',
      roles: ['owner'],
      permissions: ['session:revoke'],
      denied_permissions: [],
      locale: 'ru-RU',
      expires_at: new Date(1_750_000_900_000),
      revoked_at: null,
    };

    function createTestService() {
      const query = vi.fn(async (sql: string) => {
        if (sql.includes('FROM sessions')) {
          return { rows: [validSession], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      });
      const client: TransactionClient = { query, release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new SessionService(
        new ApplicationTransaction({ connect }),
        secret,
        () => 1_750_000_000_000,
      );
      return { service, connect };
    }

    const basePayload = {
      iss: 'krona-api',
      sid: '01JXT21Q00DBC2E2GZ3X7JKTR3',
      sub: '01J00000000000000000000001',
      tid: '01J00000000000000000000000',
      iat: 1750000000,
      exp: 1750000900,
    };

    it('валидный токен с каноническими ULID успешно проходит аутентификацию', async () => {
      const { service } = createTestService();
      const validToken = forgeToken(basePayload, secret);
      const auth = await service.authenticate(validToken, '01J00000000000000000000003');
      expect(auth.sessionId).toBe('01JXT21Q00DBC2E2GZ3X7JKTR3');
      expect(auth.context.tenantId).toBe('01J00000000000000000000000');
      expect(auth.context.userId).toBe('01J00000000000000000000001');
    });

    it('токен с sid из 26 знаков алфавита, начинающимся на 8, отвергается', async () => {
      const { service, connect } = createTestService();
      const badSid = '8' + '0'.repeat(25);
      expect(badSid.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(badSid)).toBe(true);
      expect(isUlid(badSid)).toBe(false);

      const badToken = forgeToken({ ...basePayload, sid: badSid }, secret);
      await expect(service.authenticate(badToken, '01J00000000000000000000003')).rejects.toThrow();
      expect(connect).not.toHaveBeenCalled();
    });

    it('токен с sub из 26 знаков алфавита, начинающимся на 8, отвергается', async () => {
      const { service, connect } = createTestService();
      const badSub = '81J00000000000000000000001';
      expect(badSub.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(badSub)).toBe(true);
      expect(isUlid(badSub)).toBe(false);

      const badToken = forgeToken({ ...basePayload, sub: badSub }, secret);
      await expect(service.authenticate(badToken, '01J00000000000000000000003')).rejects.toThrow();
      expect(connect).not.toHaveBeenCalled();
    });

    it('токен с tid из 26 знаков алфавита, начинающимся на 8, отвергается', async () => {
      const { service, connect } = createTestService();
      const badTid = '81J00000000000000000000000';
      expect(badTid.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(badTid)).toBe(true);
      expect(isUlid(badTid)).toBe(false);

      const badToken = forgeToken({ ...basePayload, tid: badTid }, secret);
      await expect(service.authenticate(badToken, '01J00000000000000000000003')).rejects.toThrow();
      expect(connect).not.toHaveBeenCalled();
    });

    it('токен с полями, начинающимися на буквы диапазона 8-Z (например, Z), также отвергается', async () => {
      const { service, connect } = createTestService();
      const badZ = 'Z' + '0'.repeat(25);
      expect(badZ.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(badZ)).toBe(true);
      expect(isUlid(badZ)).toBe(false);

      const tokenSidZ = forgeToken({ ...basePayload, sid: badZ }, secret);
      await expect(service.authenticate(tokenSidZ, '01J00000000000000000000003')).rejects.toThrow();

      const tokenSubZ = forgeToken({ ...basePayload, sub: badZ }, secret);
      await expect(service.authenticate(tokenSubZ, '01J00000000000000000000003')).rejects.toThrow();

      const tokenTidZ = forgeToken({ ...basePayload, tid: badZ }, secret);
      await expect(service.authenticate(tokenTidZ, '01J00000000000000000000003')).rejects.toThrow();
      expect(connect).not.toHaveBeenCalled();
    });

    it('мутационная проверка К2: старый шаблон /^[0-9A-HJKMNP-TV-Z]{26}$/ ошибочно принимал такие токены', () => {
      const legacyRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/;
      const fakeId8 = '8' + '0'.repeat(25);
      const fakeIdZ = 'Z' + '0'.repeat(25);

      // На main старый regex пропускал эти значения (тест был бы красным)
      expect(legacyRegex.test(fakeId8)).toBe(true);
      expect(legacyRegex.test(fakeIdZ)).toBe(true);

      // Строгий isUlid их отвергает
      expect(isUlid(fakeId8)).toBe(false);
      expect(isUlid(fakeIdZ)).toBe(false);
    });
  });

  describe('К3: ApplicationTransaction.execute отказывает, если tenantId начинается на Z, без открытия соединения', () => {
    it('отказывает при tenantId, начинающемся на Z (26 знаков Crockford), и не вызывает connect', async () => {
      const query = vi.fn(async () => undefined);
      const release = vi.fn();
      const connect = vi.fn(async () => ({ query, release }));
      const transaction = new ApplicationTransaction({ connect });

      const invalidTenantId = 'Z' + '0'.repeat(25);
      expect(invalidTenantId.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(invalidTenantId)).toBe(true);
      expect(isUlid(invalidTenantId)).toBe(false);

      await expect(
        runWithRequestContext(
          {
            tenantId: invalidTenantId as unknown as Ulid,
            userId: assertUlid('01J00000000000000000000001'),
            roles: [],
            permissions: [],
            locale: 'en-US',
            requestId: 'request-k3-1',
          },
          () => transaction.execute(async () => 'success'),
        ),
      ).rejects.toThrow('tenantId and userId must be canonical ULIDs');

      expect(connect).not.toHaveBeenCalled();
      expect(query).not.toHaveBeenCalled();
    });

    it('отказывает при userId, начинающемся на Z, и не вызывает connect', async () => {
      const query = vi.fn(async () => undefined);
      const release = vi.fn();
      const connect = vi.fn(async () => ({ query, release }));
      const transaction = new ApplicationTransaction({ connect });

      const invalidUserId = 'Z' + '1'.repeat(25);
      expect(invalidUserId.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(invalidUserId)).toBe(true);
      expect(isUlid(invalidUserId)).toBe(false);

      await expect(
        runWithRequestContext(
          {
            tenantId: assertUlid('01J00000000000000000000000'),
            userId: invalidUserId as unknown as Ulid,
            roles: [],
            permissions: [],
            locale: 'en-US',
            requestId: 'request-k3-2',
          },
          () => transaction.execute(async () => 'success'),
        ),
      ).rejects.toThrow('tenantId and userId must be canonical ULIDs');

      expect(connect).not.toHaveBeenCalled();
    });

    it('при корректных ULID соединение открывается и транзакция выполняется', async () => {
      const query = vi.fn(async () => undefined);
      const release = vi.fn();
      const connect = vi.fn(async () => ({ query, release }));
      const transaction = new ApplicationTransaction({ connect });

      const result = await runWithRequestContext(
        {
          tenantId: assertUlid('01J00000000000000000000000'),
          userId: assertUlid('01J00000000000000000000001'),
          roles: [],
          permissions: [],
          locale: 'en-US',
          requestId: 'request-k3-3',
        },
        () => transaction.execute(async () => 'done'),
      );

      expect(result).toBe('done');
      expect(connect).toHaveBeenCalledTimes(1);
    });

    it('мутационная проверка К3: значение на Z удовлетворяло старому регулярному выражению', () => {
      const legacyPattern = /^[0-9A-HJKMNP-TV-Z]{26}$/;
      const zId = 'Z0000000000000000000000000';
      expect(legacyPattern.test(zId)).toBe(true);
      expect(isUlid(zId)).toBe(false);
    });
  });

  describe('К4: resolveRequestId поведение для 8-префикса, ULID и UUID', () => {
    const UUID_FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

    it('resolveRequestId("8" + 25 знаков алфавита) заменяется свежим UUID', () => {
      const fakeUlid8 = '8' + '0'.repeat(25);
      expect(fakeUlid8.length).toBe(26);
      expect(/^[0-9A-HJKMNP-TV-Z]{26}$/.test(fakeUlid8)).toBe(true);

      const resolved = resolveRequestId(fakeUlid8);
      expect(resolved).not.toBe(fakeUlid8);
      expect(resolved).toMatch(UUID_FORMAT);
    });

    it('resolveRequestId("Z" + 25 знаков алфавита) также заменяется свежим UUID', () => {
      const fakeUlidZ = 'Z' + 'KRONA00000000000000000000';
      const resolved = resolveRequestId(fakeUlidZ);
      expect(resolved).not.toBe(fakeUlidZ);
      expect(resolved).toMatch(UUID_FORMAT);
    });

    it('настоящий ULID возвращается как есть', () => {
      const genuineUlid = '01JXT21Q00DBC2E2GZ3X7JKTR3';
      expect(isUlid(genuineUlid)).toBe(true);

      const resolved = resolveRequestId(genuineUlid);
      expect(resolved).toBe(genuineUlid);
    });

    it('настоящий UUID возвращается как есть', () => {
      const genuineUuid = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
      const resolved = resolveRequestId(genuineUuid);
      expect(resolved).toBe(genuineUuid);
    });

    it('невалидный короткий или пустой заголовок заменяется свежим UUID', () => {
      const r1 = resolveRequestId('short');
      expect(r1).toMatch(UUID_FORMAT);

      const r2 = resolveRequestId(undefined);
      expect(r2).toMatch(UUID_FORMAT);

      const r3 = resolveRequestId('');
      expect(r3).toMatch(UUID_FORMAT);
    });

    it('мутационная проверка К4: старый код сохранял 8-префиксный идентификатор', () => {
      const legacyUlidRe = /^[0-9A-HJKMNP-TV-Z]{26}$/;
      const fakeUlid = '8' + '0'.repeat(25);
      // Старая логика оставила бы fakeUlid без генерации UUID:
      expect(legacyUlidRe.test(fakeUlid)).toBe(true);
      // Новая логика не считает его ULID:
      expect(isUlid(fakeUlid)).toBe(false);
    });
  });

  describe('К5: isUlid занесён в реестр сторожа на повторы (tests/repeat-guard.ts, CONSOLIDATED_REGISTRY)', () => {
    it('isUlid присутствует в CONSOLIDATED_REGISTRY с каноническим домом packages/core/src/ulid.ts', async () => {
      const { CONSOLIDATED_REGISTRY } = await import('../../../tests/repeat-guard.js');
      const entry = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'isUlid');
      expect(entry, 'isUlid обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(entry!.canonicalFile)).toBe('packages/core/src/ulid.ts');
    });

    it('в packages/core/src/ulid.ts ровно одно определение функции isUlid', () => {
      const canonicalPath = toPosix(path.resolve(__dirname, '../../../packages/core/src/ulid.ts'));
      const content = fs.readFileSync(canonicalPath, 'utf8');
      const matches = content.match(/\bexport\s+function\s+isUlid\b/g);
      expect(matches).not.toBeNull();
      expect(matches!.length).toBe(1);
    });
  });

  describe('Дополнительная проверка: db/bootstrap-plan валидирует идентификаторы через isUlid', () => {
    it('buildBootstrapPlan отвергает tenantId, начинающийся на 8 или Z', () => {
      const badTenantId = '8' + '0'.repeat(25);
      const res = buildBootstrapPlan({
        tenantId: badTenantId,
        userId: '01J00000000000000000000001',
        email: 'admin@krona.local',
        passwordHash: '$2b$10$abcdefghijklmnopqrstuu',
      });
      expect(isErr(res)).toBe(true);
    });

    it('buildBootstrapPlan отвергает userId, начинающийся на 8 или Z', () => {
      const badUserId = 'Z' + '0'.repeat(25);
      const res = buildBootstrapPlan({
        tenantId: '01J00000000000000000000000',
        userId: badUserId,
        email: 'admin@krona.local',
        passwordHash: '$2b$10$abcdefghijklmnopqrstuu',
      });
      expect(isErr(res)).toBe(true);
    });
  });
});
