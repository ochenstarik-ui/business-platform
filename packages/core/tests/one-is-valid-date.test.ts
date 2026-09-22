/**
 * FND-CORE-81 — пять копий `isValidDate` в ядре: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/core/src` ровно одно определение `isValidDate` — в `valid-date.ts`.
 * - К2. `isValidDate` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/valid-date.ts` и областью
 *   `packages/core/src`.
 * - К3. Поведение:
 *   - настоящая дата — `true`;
 *   - `new Date('x')` — `false`;
 *   - строка, число, `null` — `false`;
 *   - `{ [Symbol.toStringTag]: 'Date', getTime: () => 0 }` — `false`.
 * - К4. Через публичную функцию `ownership-transfer`: поддельная дата с `Symbol.toStringTag`
 *   без `getTime` даёт отказ модуля, а не брошенное `TypeError`. На main проверка должна быть красной.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isValidDate } from '../src/valid-date.js';
import {
  requestOwnershipTransfer,
  resolveOwnershipTransferState,
  applyOwnershipTransfer,
  ValidationError,
  isErr,
  type OrganizationMember,
  type OwnershipTransfer,
} from '../src/index.js';
import { CONSOLIDATED_REGISTRY } from '../../../tests/repeat-guard.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CORE_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  file: string;
  line: number;
}

function findIsValidDateDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('isValidDate')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'isValidDate') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'isValidDate'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-81 — сведение isValidDate к одному модулю packages/core/src/valid-date.ts', () => {
  const FIVE_FORMER_OWNERS = [
    'login-email-change.ts',
    'organization-invite.ts',
    'password-history.ts',
    'session-revocation.ts',
    'ownership-transfer.ts',
  ];

  describe('К1: Единое определение isValidDate в packages/core/src', () => {
    it('во всём packages/core/src ровно одно определение isValidDate — в valid-date.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findIsValidDateDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isValidDate во всём core/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/core/src/valid-date.ts');
    });

    it('все пять бывших владельцев копий не имеют собственного определения isValidDate', () => {
      for (const fileName of FIVE_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findIsValidDateDefinitionsInFile(fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isValidDate`,
        ).toEqual([]);
      }
    });

    it('все пять файлов импортируют isValidDate из модуля valid-date', () => {
      for (const fileName of FIVE_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisValidDate\b[^}]*}\s+from\s+['"]\.\/valid-date(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} должен импортировать isValidDate из ./valid-date(.js)`,
        ).toBe(true);
      }
    });

    it('публичный вход ядра packages/core/src/index.ts НЕ экспортирует isValidDate (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(indexContent.includes('isValidDate')).toBe(false);
    });
  });

  describe('К2: isValidDate занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для isValidDate с домом packages/core/src/valid-date.ts и областью packages/core/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isValidDate');
      expect(item, 'isValidDate обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/valid-date.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });
  });

  describe('К3: Поведение функции isValidDate', () => {
    it('настоящая дата возвращает true', () => {
      expect(isValidDate(new Date())).toBe(true);
      expect(isValidDate(new Date('2026-09-22T07:11:16.000Z'))).toBe(true);
      expect(isValidDate(new Date(0))).toBe(true);
      expect(isValidDate(new Date(1789560000000))).toBe(true);
      expect(isValidDate(new Date('2026-01-01'))).toBe(true);
      expect(isValidDate(new Date(Date.now()))).toBe(true);
    });

    it('new Date("x") и даты с NaN возвращают false', () => {
      expect(isValidDate(new Date('x'))).toBe(false);
      expect(isValidDate(new Date(NaN))).toBe(false);
      expect(isValidDate(new Date('invalid-date'))).toBe(false);
      expect(isValidDate(new Date(''))).toBe(false);
    });

    it('примитивы (строка, число, null, undefined, boolean, bigint, symbol) возвращают false', () => {
      expect(isValidDate('2026-09-22')).toBe(false);
      expect(isValidDate('')).toBe(false);
      expect(isValidDate('2026-09-22T07:11:16.000Z')).toBe(false);
      expect(isValidDate(0)).toBe(false);
      expect(isValidDate(1789560000000)).toBe(false);
      expect(isValidDate(NaN)).toBe(false);
      expect(isValidDate(Infinity)).toBe(false);
      expect(isValidDate(-Infinity)).toBe(false);
      expect(isValidDate(null)).toBe(false);
      expect(isValidDate(undefined)).toBe(false);
      expect(isValidDate(true)).toBe(false);
      expect(isValidDate(false)).toBe(false);
      expect(isValidDate(0n)).toBe(false);
      expect(isValidDate(100n)).toBe(false);
      expect(isValidDate(Symbol('date'))).toBe(false);
    });

    it('обычные объекты, массивы и функции возвращают false', () => {
      expect(isValidDate({})).toBe(false);
      expect(isValidDate([])).toBe(false);
      expect(isValidDate([new Date()])).toBe(false);
      expect(isValidDate({ date: new Date() })).toBe(false);
      expect(isValidDate(() => new Date())).toBe(false);
    });

    it('поддельный объект { [Symbol.toStringTag]: "Date", getTime: () => 0 } возвращает false', () => {
      const fakeWithGetTime = { [Symbol.toStringTag]: 'Date', getTime: () => 0 };
      expect(isValidDate(fakeWithGetTime)).toBe(false);

      const fakeWithNow = { [Symbol.toStringTag]: 'Date', getTime: () => Date.now() };
      expect(isValidDate(fakeWithNow)).toBe(false);

      const fakeWithoutGetTime = { [Symbol.toStringTag]: 'Date' };
      expect(isValidDate(fakeWithoutGetTime)).toBe(false);

      const duckTypedObject = { getTime: () => 0 };
      expect(isValidDate(duckTypedObject)).toBe(false);
    });

    it('сужает тип (type guard: value is Date)', () => {
      const val: unknown = new Date('2026-09-22T00:00:00.000Z');
      if (isValidDate(val)) {
        // TypeScript проверка компиляции метода Date
        const time: number = val.getTime();
        expect(Number.isNaN(time)).toBe(false);
      } else {
        expect.unreachable('Должен был распознать как валидную дату');
      }
    });
  });

  describe('К4: Через публичную функцию ownership-transfer: поддельная дата даёт отказ модуля, а не TypeError', () => {
    const NOW = new Date('2026-09-22T07:00:00.000Z');

    const createMember = (overrides: Partial<OrganizationMember> = {}): OrganizationMember => ({
      userId: 'usr-owner-1',
      role: 'owner',
      active: true,
      mfaEnabled: true,
      ...overrides,
    });

    const createValidMembers = (): readonly OrganizationMember[] => [
      createMember({ userId: 'usr-owner-1', role: 'owner', active: true, mfaEnabled: true }),
      createMember({ userId: 'usr-admin-1', role: 'admin', active: true, mfaEnabled: true }),
    ];

    const createValidTransfer = (overrides: Partial<OwnershipTransfer> = {}): OwnershipTransfer => ({
      fromUserId: 'usr-owner-1',
      toUserId: 'usr-admin-1',
      requestedAt: NOW,
      confirmedAt: null,
      cancelledAt: null,
      ...overrides,
    });

    it('requestOwnershipTransfer: поддельная дата с Symbol.toStringTag без getTime не бросает TypeError, а даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;

      expect(() => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: fakeDateWithoutGetTime,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('requestOwnershipTransfer: поддельная дата с Symbol.toStringTag и getTime даёт отказ ValidationError', () => {
      const fakeDateWithGetTime = {
        [Symbol.toStringTag]: 'Date',
        getTime: () => NOW.getTime(),
      } as unknown as Date;

      const res = requestOwnershipTransfer({
        members: createValidMembers(),
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        now: fakeDateWithGetTime,
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
      }
    });

    it('resolveOwnershipTransferState: поддельная дата с Symbol.toStringTag без getTime в now даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;

      expect(() => {
        const res = resolveOwnershipTransferState({
          transfer: createValidTransfer(),
          now: fakeDateWithoutGetTime,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('resolveOwnershipTransferState: поддельная дата в transfer.requestedAt даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;
      const transfer = createValidTransfer({ requestedAt: fakeDateWithoutGetTime });

      expect(() => {
        const res = resolveOwnershipTransferState({
          transfer,
          now: NOW,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('resolveOwnershipTransferState: поддельная дата в transfer.confirmedAt даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;
      const transfer = createValidTransfer({ confirmedAt: fakeDateWithoutGetTime });

      expect(() => {
        const res = resolveOwnershipTransferState({
          transfer,
          now: NOW,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('resolveOwnershipTransferState: поддельная дата в transfer.cancelledAt даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;
      const transfer = createValidTransfer({ cancelledAt: fakeDateWithoutGetTime });

      expect(() => {
        const res = resolveOwnershipTransferState({
          transfer,
          now: NOW,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('applyOwnershipTransfer: поддельная дата без getTime в now даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;

      expect(() => {
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer: createValidTransfer(),
          now: fakeDateWithoutGetTime,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });

    it('applyOwnershipTransfer: поддельная дата в transfer.requestedAt даёт отказ ValidationError', () => {
      const fakeDateWithoutGetTime = { [Symbol.toStringTag]: 'Date' } as unknown as Date;
      const transfer = createValidTransfer({ requestedAt: fakeDateWithoutGetTime });

      expect(() => {
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: NOW,
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      }).not.toThrow();
    });
  });
});
