/**
 * FND-CORE-85 — проверка «объект-запись» в ядре: одно имя isRecord.
 *
 * Требования задания:
 * 1. Проверка, что в packages/core/src нет ни одного определения isObj, а оба файла
 *    (membership-removal.ts, ownership-transfer.ts) импортируют isRecord из ./is-record.js.
 * 2. Поведенческие проверки для каждого из двух файлов: вход-массив или null на месте
 *    объекта (участник организации в membership-removal, передача владения в
 *    ownership-transfer) отвергается с ожидаемой причиной. Сверяй текст причины, а не голый
 *    toThrow/ok === false.
 * 3. Порчи, приведи строку Tests для каждой:
 *    - в membership-removal.ts заменить isRecord местной проверкой без !Array.isArray(...) —
 *      падает поведенческая проверка именно этого файла;
 *    - то же в ownership-transfer.ts;
 *    - вернуть в любой из файлов определение isObj — падает проверка из п.1.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Быстрые проверки в процессе, соблюдение общего бюджета 20 сек.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  planMembershipRemoval,
  canRemoveMember,
  requestOwnershipTransfer,
  resolveOwnershipTransferState,
  applyOwnershipTransfer,
  ValidationError,
  isErr,
  type OrganizationMember,
  type OwnershipTransfer,
} from '../src/index.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для совместимости Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CORE_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  readonly file: string;
  readonly line: number;
}

function findIsObjDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('isObj')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. Function declaration: function isObj(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'isObj') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 2. Variable declaration: const/let/var isObj = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'isObj'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 3. Class declaration: class isObj ...
    else if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text === 'isObj'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 4. Export specifier renaming to isObj: export { ... as isObj }
    else if (
      ts.isExportSpecifier(node) &&
      node.propertyName &&
      node.name.text === 'isObj' &&
      node.propertyName.text !== 'isObj'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-85 — проверка «объект-запись» в ядре: одно имя isRecord', () => {
  const TARGET_FILES = [
    'membership-removal.ts',
    'ownership-transfer.ts',
  ] as const;

  const NOW = new Date('2026-09-26T12:00:00.000Z');

  const createValidMember = (overrides: Partial<OrganizationMember> = {}): OrganizationMember => ({
    userId: 'usr-owner-1',
    role: 'owner',
    active: true,
    mfaEnabled: true,
    ...overrides,
  });

  const createValidMembers = (): readonly OrganizationMember[] => [
    createValidMember({ userId: 'usr-owner-1', role: 'owner' }),
    createValidMember({ userId: 'usr-admin-1', role: 'admin' }),
    createValidMember({ userId: 'usr-member-1', role: 'member' }),
    createValidMember({ userId: 'usr-guest-1', role: 'guest' }),
  ];

  describe('Требование 1: Отсутствие определений isObj и канонический импорт isRecord', () => {
    it('во всём packages/core/src нет ни одного определения isObj', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findIsObjDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions,
        `В packages/core/src обнаружены определения isObj: ${JSON.stringify(allDefinitions)}`,
      ).toEqual([]);
    });

    it('оба файла (membership-removal.ts и ownership-transfer.ts) импортируют isRecord из ./is-record.js', () => {
      for (const fileName of TARGET_FILES) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const content = fs.readFileSync(fullPath, 'utf-8');

        expect(
          /import\s+{[^}]*\bisRecord\b[^}]*}\s+from\s+['"]\.\/is-record(?:\.js)?['"]/.test(content),
          `Файл ${fileName} должен импортировать isRecord из ./is-record(.js)`,
        ).toBe(true);

        expect(
          /\bisObj\b/.test(content),
          `Файл ${fileName} не должен содержать упоминаний устаревшего имени isObj`,
        ).toBe(false);
      }
    });
  });

  describe('Требование 2: Поведенческие проверки membership-removal.ts', () => {
    it('planMembershipRemoval отвергает null на месте участника с причиной invalid_type', () => {
      const result = planMembershipRemoval({
        members: [null as unknown as OrganizationMember],
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('members');
        expect(result.error.details.reason).toBe('invalid_type');
        expect(result.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }
    });

    it('planMembershipRemoval отвергает вход-массив на месте участника с причиной invalid_type', () => {
      // 1. Пустой массив на месте элемента участника
      const resEmptyArray = planMembershipRemoval({
        members: [[] as unknown as OrganizationMember],
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(resEmptyArray)).toBe(true);
      if (isErr(resEmptyArray)) {
        expect(resEmptyArray.error).toBeInstanceOf(ValidationError);
        expect(resEmptyArray.error.details.field).toBe('members');
        expect(resEmptyArray.error.details.reason).toBe('invalid_type');
        expect(resEmptyArray.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }

      // 2. Массив с валидными свойствами участника (Array.isArray === true, но typeof === 'object')
      const arrayWithMemberProps = Object.assign(['extra-element'], {
        userId: 'usr-member-1',
        role: 'member',
        active: true,
        mfaEnabled: true,
      });

      const resArrayWithProps = planMembershipRemoval({
        members: [arrayWithMemberProps as unknown as OrganizationMember],
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(resArrayWithProps)).toBe(true);
      if (isErr(resArrayWithProps)) {
        expect(resArrayWithProps.error).toBeInstanceOf(ValidationError);
        expect(resArrayWithProps.error.details.field).toBe('members');
        expect(resArrayWithProps.error.details.reason).toBe('invalid_type');
        expect(resArrayWithProps.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }
    });

    it('canRemoveMember отвергает null и массив на месте участника с причиной invalid_type', () => {
      const resNull = canRemoveMember({
        members: [null as unknown as OrganizationMember],
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(resNull)).toBe(true);
      if (isErr(resNull)) {
        expect(resNull.error).toBeInstanceOf(ValidationError);
        expect(resNull.error.details.field).toBe('members');
        expect(resNull.error.details.reason).toBe('invalid_type');
        expect(resNull.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }

      const arrayWithMemberProps = Object.assign(['extra-element'], {
        userId: 'usr-member-1',
        role: 'member',
        active: true,
        mfaEnabled: true,
      });
      const resArray = canRemoveMember({
        members: [arrayWithMemberProps as unknown as OrganizationMember],
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(resArray)).toBe(true);
      if (isErr(resArray)) {
        expect(resArray.error).toBeInstanceOf(ValidationError);
        expect(resArray.error.details.field).toBe('members');
        expect(resArray.error.details.reason).toBe('invalid_type');
        expect(resArray.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Требование 2: Поведенческие проверки ownership-transfer.ts', () => {
    it('resolveOwnershipTransferState отвергает null на месте transfer с причиной invalid_type', () => {
      const res = resolveOwnershipTransferState({
        transfer: null as unknown as OwnershipTransfer,
        now: NOW,
      });

      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details.field).toBe('transfer');
        expect(res.error.details.reason).toBe('invalid_type');
        expect(res.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }
    });

    it('resolveOwnershipTransferState отвергает вход-массив на месте transfer с причиной invalid_type', () => {
      // 1. Пустой массив
      const resEmpty = resolveOwnershipTransferState({
        transfer: [] as unknown as OwnershipTransfer,
        now: NOW,
      });
      expect(isErr(resEmpty)).toBe(true);
      if (isErr(resEmpty)) {
        expect(resEmpty.error).toBeInstanceOf(ValidationError);
        expect(resEmpty.error.details.field).toBe('transfer');
        expect(resEmpty.error.details.reason).toBe('invalid_type');
        expect(resEmpty.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }

      // 2. Массив со всеми валидными свойствами передачи владения
      const arrayWithTransferProps = Object.assign(['extra-element'], {
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        requestedAt: NOW,
        confirmedAt: null,
        cancelledAt: null,
      });

      const resArrayWithProps = resolveOwnershipTransferState({
        transfer: arrayWithTransferProps as unknown as OwnershipTransfer,
        now: NOW,
      });
      expect(isErr(resArrayWithProps)).toBe(true);
      if (isErr(resArrayWithProps)) {
        expect(resArrayWithProps.error).toBeInstanceOf(ValidationError);
        expect(resArrayWithProps.error.details.field).toBe('transfer');
        expect(resArrayWithProps.error.details.reason).toBe('invalid_type');
        expect(resArrayWithProps.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }
    });

    it('applyOwnershipTransfer отвергает null на месте transfer с причиной invalid_type', () => {
      const validMembers = createValidMembers();
      const res = applyOwnershipTransfer({
        transfer: null as unknown as OwnershipTransfer,
        members: validMembers,
        actorUserId: 'usr-owner-1',
      });

      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details.field).toBe('transfer');
        expect(res.error.details.reason).toBe('invalid_type');
        expect(res.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }
    });

    it('applyOwnershipTransfer отвергает вход-массив на месте transfer с причиной invalid_type', () => {
      const validMembers = createValidMembers();

      // 1. Пустой массив
      const resEmpty = applyOwnershipTransfer({
        transfer: [] as unknown as OwnershipTransfer,
        members: validMembers,
        actorUserId: 'usr-owner-1',
      });
      expect(isErr(resEmpty)).toBe(true);
      if (isErr(resEmpty)) {
        expect(resEmpty.error).toBeInstanceOf(ValidationError);
        expect(resEmpty.error.details.field).toBe('transfer');
        expect(resEmpty.error.details.reason).toBe('invalid_type');
        expect(resEmpty.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }

      // 2. Массив со всеми валидными свойствами передачи владения
      const arrayWithTransferProps = Object.assign(['extra-element'], {
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        requestedAt: NOW,
        confirmedAt: null,
        cancelledAt: null,
      });

      const resArrayWithProps = applyOwnershipTransfer({
        transfer: arrayWithTransferProps as unknown as OwnershipTransfer,
        members: validMembers,
        actorUserId: 'usr-owner-1',
      });
      expect(isErr(resArrayWithProps)).toBe(true);
      if (isErr(resArrayWithProps)) {
        expect(resArrayWithProps.error).toBeInstanceOf(ValidationError);
        expect(resArrayWithProps.error.details.field).toBe('transfer');
        expect(resArrayWithProps.error.details.reason).toBe('invalid_type');
        expect(resArrayWithProps.error.details).toEqual({
          field: 'transfer',
          reason: 'invalid_type',
        });
      }
    });

    it('requestOwnershipTransfer отвергает null и вход-массив на месте участника с причиной invalid_type', () => {
      const resNull = requestOwnershipTransfer({
        members: [null as unknown as OrganizationMember],
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        now: NOW,
      });
      expect(isErr(resNull)).toBe(true);
      if (isErr(resNull)) {
        expect(resNull.error).toBeInstanceOf(ValidationError);
        expect(resNull.error.details.field).toBe('members');
        expect(resNull.error.details.reason).toBe('invalid_type');
        expect(resNull.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }

      const arrayWithMemberProps = Object.assign(['extra-element'], {
        userId: 'usr-owner-1',
        role: 'owner',
        active: true,
        mfaEnabled: true,
      });
      const resArray = requestOwnershipTransfer({
        members: [arrayWithMemberProps as unknown as OrganizationMember],
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        now: NOW,
      });
      expect(isErr(resArray)).toBe(true);
      if (isErr(resArray)) {
        expect(resArray.error).toBeInstanceOf(ValidationError);
        expect(resArray.error.details.field).toBe('members');
        expect(resArray.error.details.reason).toBe('invalid_type');
        expect(resArray.error.details).toEqual({
          field: 'members',
          reason: 'invalid_type',
        });
      }
    });
  });
});
