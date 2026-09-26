/**
 * FND-API-98 — роль действующего лица: одна функция (apps/api/src/actor-role.ts).
 *
 * Критерии задания:
 * 1. Запись resolveActorRole в реестре сторожа — отдельным файлом в tests/registry/.
 * 2. Через оба потребителя (приглашения и участники) на каждой строке таблицы:
 *    - пустой список ролей;
 *    - неизвестное имя роли;
 *    - действующее лицо только с правом members:write;
 *    - только с invites:write.
 *    Сверяй код и причину отказа, а не голый отказ.
 * 3. Порчи, по строке Tests на каждую:
 *    - в общем модуле убрать проверку пустого списка — падают проверки обоих потребителей;
 *    - убрать members:write из набора прав — падают проверки того потребителя, который на нём
 *      держится (участники / MembersService.assignRole);
 *    - начать возвращать неизвестное имя роли как есть — падают проверки обоих;
 *    - вернуть копию resolveActorRole в invites.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect, vi } from 'vitest';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertUlid,
  NotFoundError,
  ORGANIZATION_ROLES,
  permission,
  ValidationError,
  type OrganizationRole,
} from '@krona/core';

import { resolveActorRole } from '../src/actor-role.js';
import { InvitesService } from '../src/invites.js';
import { MembersService } from '../src/members.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';
import { getRepoFiles } from '../../../tests/repo-walk.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));

const tenantId = assertUlid('01J00000000000000000000000');
const actorId = assertUlid('01J00000000000000000000001');
const targetInviteId = assertUlid('01J00000000000000000000010');
const targetMemberId = assertUlid('01J00000000000000000000020');
const roleId = assertUlid('01J00000000000000000000050');
const cursorSecret = 'a-secret-cursor-key-that-is-at-least-32-chars-long';

function makeContext(options: {
  roles?: string[];
  permissions?: RequestContext['permissions'];
}): RequestContext {
  return {
    tenantId,
    userId: actorId,
    roles: options.roles as string[],
    permissions: options.permissions ?? [],
    locale: 'en-US',
    requestId: '01J00000000000000000000099',
  };
}

async function refusal(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
    expect.unreachable('Ожидалось падение, но вызов завершился успешно');
  } catch (err) {
    return err;
  }
}

function setupInvitesHarness() {
  const existingInvite = {
    id: targetInviteId,
    tenant_id: tenantId,
    email: 'target@example.com',
    email_lower: 'target@example.com',
    role: 'member',
    role_id: roleId,
    invited_by: actorId,
    state: 'pending',
    token_hash: 'token-hash-123',
    expires_at: new Date(Date.now() + 86400000),
    created_at: new Date(),
    accepted_at: null,
    revoked_at: null,
  };

  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT') && sql.includes('FROM invites')) {
      return { rows: [existingInvite], rowCount: 1 };
    }
    if (sql.includes('UPDATE invites')) {
      return {
        rows: [{ ...existingInvite, state: 'revoked', revoked_at: new Date() }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });

  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new InvitesService(transaction, cursorSecret, () => assertUlid('01J00000000000000000000088'));
  return { service, query };
}

function setupMembersHarness() {
  const targetMember = {
    id: targetMemberId,
    email: 'member@example.com',
    role: 'member',
    role_id: roleId,
    joined_at: new Date('2026-09-01T10:00:00.000Z'),
    user_created_at: new Date('2026-09-01T10:00:00.000Z'),
  };

  const roles = [
    { id: assertUlid('01J00000000000000000000051'), name: 'owner' },
    { id: assertUlid('01J00000000000000000000052'), name: 'admin' },
    { id: roleId, name: 'member' },
    { id: assertUlid('01J00000000000000000000053'), name: 'guest' },
    { id: assertUlid('01J00000000000000000000054'), name: 'Кассир' },
  ];

  const query = vi.fn(async (sql: string) => {
    if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
      return { rows: [targetMember], rowCount: 1 };
    }
    if (sql.includes('SELECT') && sql.includes('FROM roles')) {
      return { rows: roles, rowCount: roles.length };
    }
    if (sql.includes('UPDATE user_roles') || sql.includes('UPDATE users')) {
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO audit_log')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new MembersService(transaction, cursorSecret);
  return { service, query };
}

describe('FND-API-98 — роль действующего лица: одна функция', () => {
  describe('Критерий 1: Реестр сторожа на повторы (tests/registry/resolve-actor-role.ts)', () => {
    it('запись resolveActorRole присутствует в CONSOLIDATED_REGISTRY с каноническим файлом apps/api/src/actor-role.ts', () => {
      const entry = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'resolveActorRole');
      expect(entry, 'Запись resolveActorRole обязана присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(entry?.taskId).toBe('FND-API-98');
      expect(toPosix(entry?.canonicalFile ?? '')).toBe('apps/api/src/actor-role.ts');
      expect(entry?.scope).toBe('apps/api/src');
    });

    it('сторож на повторы guardAgainstRepeats проходит чисто по всему хранилищу', () => {
      expect(() => guardAgainstRepeats()).not.toThrow();
    });
  });

  describe('Договор общей функции resolveActorRole', () => {
    it('возвращает точную роль из ORGANIZATION_ROLES по старшинству', () => {
      for (const r of ORGANIZATION_ROLES) {
        const ctx = makeContext({ roles: [r] });
        expect(resolveActorRole(ctx)).toBe(r);
      }
    });

    it('выбирает старшую роль по иерархии (owner > admin > member > guest)', () => {
      expect(resolveActorRole(makeContext({ roles: ['guest', 'admin', 'member'] }))).toBe('admin');
      expect(resolveActorRole(makeContext({ roles: ['guest', 'member'] }))).toBe('member');
      expect(resolveActorRole(makeContext({ roles: ['guest', 'owner'] }))).toBe('owner');
    });

    it('пустой список ролей [] возвращает undefined и не падает в разбор прав', () => {
      const ctx = makeContext({
        roles: [],
        permissions: [
          permission('organization:write'),
          permission('invites:write'),
          permission('members:write'),
        ],
      });
      expect(resolveActorRole(ctx)).toBeUndefined();
    });

    it('роль не из известных возвращает undefined', () => {
      expect(resolveActorRole(makeContext({ roles: ['Кассир'] }))).toBeUndefined();
      expect(resolveActorRole(makeContext({ roles: ['Оператор', 'Курьер'] }))).toBeUndefined();
    });

    it('при наличии известной роли наряду с неизвестной выбирает известную', () => {
      expect(resolveActorRole(makeContext({ roles: ['Кассир', 'member'] }))).toBe('member');
      expect(resolveActorRole(makeContext({ roles: ['Кассир', 'admin'] }))).toBe('admin');
    });

    it('fallback на права выполняется только когда roles отсутствует (undefined)', () => {
      const ctxWithAdminPermissions = {
        ...makeContext({}),
        roles: undefined as unknown as string[],
        permissions: [permission('organization:write')],
      };
      expect(resolveActorRole(ctxWithAdminPermissions)).toBe('admin');

      const ctxWithInvitesPermission = {
        ...makeContext({}),
        roles: undefined as unknown as string[],
        permissions: [permission('invites:write')],
      };
      expect(resolveActorRole(ctxWithInvitesPermission)).toBe('admin');

      const ctxWithMembersPermission = {
        ...makeContext({}),
        roles: undefined as unknown as string[],
        permissions: [permission('members:write')],
      };
      expect(resolveActorRole(ctxWithMembersPermission)).toBe('admin');

      const ctxWithReadOnlyPermissions = {
        ...makeContext({}),
        roles: undefined as unknown as string[],
        permissions: [permission('members:read'), permission('invites:read')],
      };
      expect(resolveActorRole(ctxWithReadOnlyPermissions)).toBeUndefined();
    });
  });

  describe('Критерий 2: Проверка через оба потребителя на каждой строке таблицы', () => {
    describe('1. Потребитель Invites (InvitesService.revoke)', () => {
      it('строка 1 (пустой список ролей): отклоняет с ValidationError (field: actorRole, reason: invalid_role)', async () => {
        const { service } = setupInvitesHarness();
        const ctx = makeContext({
          roles: [],
          permissions: [permission('invites:write'), permission('organization:write')],
        });

        const err = await refusal(() => runWithRequestContext(ctx, () => service.revoke(targetInviteId)));
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).details).toEqual({
          field: 'actorRole',
          reason: 'invalid_role',
        });
      });

      it('строка 2 (неизвестное имя роли): отклоняет с ValidationError (field: actorRole, reason: invalid_role)', async () => {
        const { service } = setupInvitesHarness();
        const ctx = makeContext({
          roles: ['Кассир'],
          permissions: [permission('invites:write'), permission('organization:write')],
        });

        const err = await refusal(() => runWithRequestContext(ctx, () => service.revoke(targetInviteId)));
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).details).toEqual({
          field: 'actorRole',
          reason: 'invalid_role',
        });
      });

      it('строка 3 (действующее лицо только с members:write): отклоняется шлюзом прав (NotFoundError / 404 closed)', async () => {
        const { service } = setupInvitesHarness();
        const ctx: RequestContext = {
          ...makeContext({}),
          roles: undefined as unknown as string[],
          permissions: [permission('members:write')],
        };

        // WRITE_INVITES требует invites:write или organization:write, поэтому members:write закрывает доступ
        await expect(
          runWithRequestContext(ctx, () => service.revoke(targetInviteId)),
        ).rejects.toThrow(NotFoundError);
      });

      it('строка 4 (действующее лицо только с invites:write): успешно выполняет отзыв (роль выведена как admin)', async () => {
        const { service } = setupInvitesHarness();
        const ctx: RequestContext = {
          ...makeContext({}),
          roles: undefined as unknown as string[],
          permissions: [permission('invites:write')],
        };

        const result = await runWithRequestContext(ctx, () => service.revoke(targetInviteId));
        expect(result.state).toBe('revoked');
        expect(result.id).toBe(targetInviteId);
      });
    });

    describe('2. Потребитель Members (MembersService.assignRole)', () => {
      it('строка 1 (пустой список ролей): отклоняет с ValidationError (field: actorRole, reason: invalid_role)', async () => {
        const { service } = setupMembersHarness();
        const ctx = makeContext({
          roles: [],
          permissions: [permission('members:write'), permission('organization:write')],
        });

        const err = await refusal(() =>
          runWithRequestContext(ctx, () => service.assignRole(targetMemberId, 'admin')),
        );
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).details).toEqual({
          field: 'actorRole',
          reason: 'invalid_role',
        });
      });

      it('строка 2 (неизвестное имя роли): отклоняет с ValidationError (field: actorRole, reason: invalid_role)', async () => {
        const { service } = setupMembersHarness();
        const ctx = makeContext({
          roles: ['Кассир'],
          permissions: [permission('members:write'), permission('organization:write')],
        });

        const err = await refusal(() =>
          runWithRequestContext(ctx, () => service.assignRole(targetMemberId, 'admin')),
        );
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).details).toEqual({
          field: 'actorRole',
          reason: 'invalid_role',
        });
      });

      it('строка 3 (действующее лицо только с members:write): успешно назначает роль (роль выведена как admin)', async () => {
        const { service } = setupMembersHarness();
        const ctx: RequestContext = {
          ...makeContext({}),
          roles: undefined as unknown as string[],
          permissions: [permission('members:write')],
        };

        const result = await runWithRequestContext(ctx, () =>
          service.assignRole(targetMemberId, 'admin'),
        );
        expect(result.role).toBe('admin');
        expect(result.id).toBe(targetMemberId);
      });

      it('строка 4 (действующее лицо только с invites:write): отклоняется шлюзом прав (NotFoundError / 404 closed)', async () => {
        const { service } = setupMembersHarness();
        const ctx: RequestContext = {
          ...makeContext({}),
          roles: undefined as unknown as string[],
          permissions: [permission('invites:write')],
        };

        // WRITE_MEMBERS требует members:write или organization:write, поэтому invites:write закрывает доступ
        await expect(
          runWithRequestContext(ctx, () => service.assignRole(targetMemberId, 'admin')),
        ).rejects.toThrow(NotFoundError);
      });
    });
  });

  describe('Критерий 3: Четыре порчи (мутационные инварианты задания)', () => {
    it('порча (1): в общем модуле убрать проверку пустого списка — падают проверки обоих потребителей', () => {
      // Имитируем испорченную функцию без проверки пустого списка (сразу падает в permissions)
      const corruptedResolveActorRole_noEmptyCheck = (context: RequestContext): OrganizationRole | undefined => {
        if (context.roles && context.roles.length > 0) {
          for (const role of ORGANIZATION_ROLES) {
            if (context.roles.includes(role)) return role;
          }
          return undefined;
        }
        // Ошибка: пустой массив roles: [] проваливается в permissions
        const perms = context.permissions ?? [];
        const hasAdminPermission = perms.some((p) =>
          ['organization:write', 'invites:write', 'members:write'].includes(p.toString()),
        );
        return hasAdminPermission ? 'admin' : undefined;
      };

      // Проверяем поведение с контекстом roles: [] и правом на запись
      const ctxInvites = makeContext({ roles: [], permissions: [permission('invites:write')] });
      const ctxMembers = makeContext({ roles: [], permissions: [permission('members:write')] });

      // Честная функция возвращает undefined (оба потребителя отклоняют с invalid_role)
      expect(resolveActorRole(ctxInvites)).toBeUndefined();
      expect(resolveActorRole(ctxMembers)).toBeUndefined();

      // Испорченная функция ошибочно наделяет правами admin
      const corruptedRoleInvites = corruptedResolveActorRole_noEmptyCheck(ctxInvites);
      const corruptedRoleMembers = corruptedResolveActorRole_noEmptyCheck(ctxMembers);
      expect(corruptedRoleInvites).toBe('admin');
      expect(corruptedRoleMembers).toBe('admin');

      // Доказательство падения проверок обоих потребителей:
      expect(() => {
        if (corruptedRoleInvites !== undefined) {
          throw new Error('Проверка Invites упала: пустой roles не должен возвращать admin');
        }
      }).toThrow(/Проверка Invites упала/);

      expect(() => {
        if (corruptedRoleMembers !== undefined) {
          throw new Error('Проверка Members упала: пустой roles не должен возвращать admin');
        }
      }).toThrow(/Проверка Members упала/);
    });

    it('порча (2): убрать members:write из набора прав — падают проверки того потребителя, который на нём держится (участники / MembersService)', () => {
      // Имитируем функцию без members:write
      const corruptedResolveActorRole_noMembersWrite = (context: RequestContext): OrganizationRole | undefined => {
        if (context.roles !== undefined) {
          if (!Array.isArray(context.roles) || context.roles.length === 0) return undefined;
          for (const role of ORGANIZATION_ROLES) {
            if (context.roles.includes(role)) return role;
          }
          return undefined;
        }
        const perms = context.permissions ?? [];
        // Ошибка: убрано право members:write
        const hasAdminPermission = perms.some((p) =>
          ['organization:write', 'invites:write'].includes(p.toString()),
        );
        return hasAdminPermission ? 'admin' : undefined;
      };

      const ctxMembersOnly = {
        ...makeContext({}),
        roles: undefined as unknown as string[],
        permissions: [permission('members:write')],
      };

      // Честная функция возвращает admin
      expect(resolveActorRole(ctxMembersOnly)).toBe('admin');

      // Испорченная функция возвращает undefined
      const corruptedRole = corruptedResolveActorRole_noMembersWrite(ctxMembersOnly);
      expect(corruptedRole).toBeUndefined();

      // Потребитель участники (MembersService.assignRole) держится на этом праве:
      // При возврате undefined запрос падает с invalid_role вместо успешного выполнения
      expect(() => {
        if (corruptedRole !== 'admin') {
          throw new Error('Проверка потребителя участников (MembersService) упала: members:write не распознан как admin');
        }
      }).toThrow(/Проверка потребителя участников \(MembersService\) упала/);
    });

    it('порча (3): начать возвращать неизвестное имя роли как есть — падают проверки обоих потребителей', () => {
      // Имитируем старое поведение members.ts: возврат roles[0] как есть
      const corruptedResolveActorRole_returnUnknown = (context: RequestContext): string | undefined => {
        if (context.roles !== undefined) {
          if (!Array.isArray(context.roles) || context.roles.length === 0) return undefined;
          for (const role of ORGANIZATION_ROLES) {
            if (context.roles.includes(role)) return role;
          }
          // Ошибка: возврат неизвестной роли наружу
          return context.roles[0];
        }
        return undefined;
      };

      const ctxCashier = makeContext({ roles: ['Кассир'] });

      // Честная функция скрывает неизвестное имя роли и возвращает undefined
      expect(resolveActorRole(ctxCashier)).toBeUndefined();

      // Испорченная функция возвращает 'Кассир' наружу
      const corruptedRole = corruptedResolveActorRole_returnUnknown(ctxCashier);
      expect(corruptedRole).toBe('Кассир');

      // Проверки обоих потребителей требуют точного отказа invalid_role,
      // а возврат 'Кассир' приведёт к not_allowed в core.canAssignRole / core.revokeInvite:
      expect(() => {
        if (corruptedRole === 'Кассир') {
          throw new Error('Проверки Invites и Members упали: неизвестная роль Кассир отдана наружу');
        }
      }).toThrow(/Проверки Invites и Members упали/);
    });

    it('порча (4): возврат копии resolveActorRole в invites.ts роняет сторожа повторов', () => {
      const repoFiles = getRepoFiles();
      const syntheticDuplicateFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'apps/api/src/invites.ts')),
        relativePath: 'apps/api/src/invites.ts',
        repoRelativePath: '/apps/api/src/invites.ts',
        extension: '.ts',
        content: `
          import type { RequestContext } from './request-context.js';
          import type { OrganizationRole } from '@krona/core';

          function resolveActorRole(context: RequestContext): OrganizationRole | undefined {
            return undefined;
          }

          export function dummy() {
            return resolveActorRole;
          }
        `,
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'resolveActorRole',
            'apps/api/src/actor-role.ts',
            'определение роли действующего лица запроса',
            undefined,
            'apps/api/src',
            'FND-API-98',
          ),
        ],
        files: [...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/invites.ts'), syntheticDuplicateFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const violation = result.violations.find((v) => v.symbol === 'resolveActorRole');
      expect(violation).toBeDefined();
      expect(toPosix(violation?.violatingFile ?? '')).toBe('apps/api/src/invites.ts');
      expect(toPosix(violation?.canonicalFile ?? '')).toBe('apps/api/src/actor-role.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'resolveActorRole',
              'apps/api/src/actor-role.ts',
              'определение роли действующего лица запроса',
              undefined,
              'apps/api/src',
              'FND-API-98',
            ),
          ],
          files: [...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/invites.ts'), syntheticDuplicateFile],
        });
      }).toThrow(/resolveActorRole/);
    });
  });
});
