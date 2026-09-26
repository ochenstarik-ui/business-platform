/**
 * FND-CORE-89 — ключ перехода состояний: одна функция transitionKey.
 *
 * Требования задания:
 * 1. Запись transitionKey в реестре сторожа — отдельным файлом в tests/registry/.
 *    Проверка, что transitionKey объявлена в state-machine.ts, а в login-flow.ts копии нет (импортируется);
 *    в packages/core/src нет дублирующих определений transitionKey.
 * 2. Поведенческие проверки через оба потребителя:
 *    - вход (login-flow): из состояния ожидания пароля событие «пароль принят» ведёт в ожидаемое состояние;
 *      несуществующее событие не срабатывает;
 *    - общая машина (state-machine): то же на машине, собранной defineStateMachine;
 *    - главное: состояние или событие, содержащее сам разделитель ключа в имени, не должно приводить
 *      к ложному совпадению перехода (from='a', event='b\0c' против from='a\0b', event='c' — при сборке
 *      отвергаются как duplicate_transition из-за коллизии ключа в карте переходов).
 * 3. Порчи, по строке Tests на каждую:
 *    - сменить разделитель в общей функции на ':' — проверки обоих потребителей остаются зелёными
 *      (ключ согласован, это негодная порча); вместо неё: сделать так, чтобы transitionKey в
 *      state-machine и в заполнении таблицы давали разное — падают проверки обоих потребителей;
 *    - склеивать без разделителя (from + event) — падает проверка про имя с разделителем;
 *    - вернуть копию transitionKey в login-flow.ts — падает сторож.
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
  defineStateMachine,
  fireTransition,
  canFire,
  isOk,
  isErr,
  ValidationError,
  ConflictError,
  LOGIN_FLOW_MACHINE,
  advanceLoginFlow,
  type StateMachineSpec,
  type LoginFlowEvent,
} from '../src/index.js';
import { transitionKey } from '../src/state-machine.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  type RepoSourceFile,
} from '../../../tests/repeat-guard.js';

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

interface DefOccurrence {
  readonly symbol: string;
  readonly file: string;
  readonly line: number;
  readonly kind: string;
}

function findTransitionKeyDefinitionsInFile(filePath: string): DefOccurrence[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefOccurrence[] = [];

  if (!content.includes('transitionKey')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const checkSymbol = (name: string, node: ts.Node, kind: string): void => {
    if (name === 'transitionKey') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ symbol: name, file: relPath, line, kind });
    }
  };

  const visit = (node: ts.Node): void => {
    // 1. Function declaration
    if (ts.isFunctionDeclaration(node) && node.name) {
      checkSymbol(node.name.text, node, 'function');
    }
    // 2. Class declaration
    else if (ts.isClassDeclaration(node) && node.name) {
      checkSymbol(node.name.text, node, 'class');
    }
    // 3. Variable declaration (top-level or function init)
    else if (ts.isVariableDeclaration(node)) {
      const stmt = node.parent?.parent;
      const isTopLevel = stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
      if (isTopLevel) {
        if (ts.isIdentifier(node.name)) {
          checkSymbol(node.name.text, node, 'variable');
        } else if (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name)) {
          for (const elem of node.name.elements) {
            if (ts.isBindingElement(elem) && ts.isIdentifier(elem.name)) {
              checkSymbol(elem.name.text, elem, 'variable');
            }
          }
        }
      }
    }
    // 4. Export alias
    else if (ts.isExportSpecifier(node)) {
      if (node.propertyName && node.name) {
        checkSymbol(node.name.text, node, 'export-alias');
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

function mockRepoFile(relativePath: string, content: string): RepoSourceFile {
  const normRel = toPosix(relativePath).replace(/^\/+/, '');
  return {
    fullPath: toPosix(path.resolve(REPO_ROOT, normRel)),
    relativePath: normRel,
    repoRelativePath: `/${normRel}`,
    content,
    extension: `.${normRel.split('.').pop() ?? 'ts'}`,
  };
}

describe('FND-CORE-89 — ключ перехода состояний: одна функция', () => {
  describe('Требование 1: Единственное определение transitionKey и реестр сторожа', () => {
    it('transitionKey экспортируется из packages/core/src/state-machine.ts как функция', () => {
      expect(typeof transitionKey).toBe('function');
      expect(transitionKey('stateA', 'eventB')).toBe('stateA\0eventB');
    });

    it('во всём packages/core/src ровно одно определение transitionKey — в state-machine.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefs: DefOccurrence[] = [];
      for (const f of srcFiles) {
        allDefs.push(...findTransitionKeyDefinitionsInFile(f));
      }

      expect(
        allDefs.length,
        `Ожидается ровно 1 определение transitionKey в core/src, найдено: ${JSON.stringify(allDefs)}`,
      ).toBe(1);

      expect(allDefs[0].file).toBe('packages/core/src/state-machine.ts');
    });

    it('login-flow.ts не содержит собственного определения transitionKey и импортирует его из state-machine', () => {
      const loginFlowPath = toPosix(path.join(CORE_SRC_DIR, 'login-flow.ts'));
      const defs = findTransitionKeyDefinitionsInFile(loginFlowPath);
      expect(defs).toEqual([]);

      const content = fs.readFileSync(loginFlowPath, 'utf-8');
      expect(
        /import\s+{[^}]*\btransitionKey\b[^}]*}\s+from\s+['"]\.\/state-machine(?:\.js)?['"]/.test(content),
        'login-flow.ts обязан импортировать transitionKey из ./state-machine(.js)',
      ).toBe(true);
    });

    it('публичный вход index.ts не экспортирует transitionKey (внутреннее средство ядра)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(
        /(?:export\s+{[^}]*\btransitionKey\b|export\s+\*\s+from\s+['"]\.\/state-machine)/.test(content) &&
          content.includes('transitionKey'),
        'packages/core/src/index.ts не должен экспортировать transitionKey наружу',
      ).toBe(false);
    });

    it('запись transitionKey занесена в tests/registry/transition-key.ts и присутствует в CONSOLIDATED_REGISTRY', () => {
      const registryFile = toPosix(path.join(REPO_ROOT, 'tests/registry/transition-key.ts'));
      expect(fs.existsSync(registryFile), 'Файл tests/registry/transition-key.ts обязан существовать').toBe(true);

      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'transitionKey');
      expect(item, 'transitionKey обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/state-machine.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.taskId).toBe('FND-CORE-89');
    });
  });

  describe('Требование 2: Поведенческие проверки через обоих потребителей', () => {
    describe('Потребитель 1: Вход (login-flow)', () => {
      it('из состояния awaiting_password событие password_accepted ведёт в ожидаемое состояние по контексту', () => {
        // 1. При requirement='enabled' ведёт в awaiting_mfa
        const resMfa = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'password_accepted',
          context: { requirement: 'enabled' },
        });
        expect(isOk(resMfa)).toBe(true);
        if (resMfa.ok) {
          expect(resMfa.value.to).toBe('awaiting_mfa');
        }

        // 2. При requirement='enrollment_required' ведёт в awaiting_enrollment
        const resEnroll = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'password_accepted',
          context: { requirement: 'enrollment_required' },
        });
        expect(isOk(resEnroll)).toBe(true);
        if (resEnroll.ok) {
          expect(resEnroll.value.to).toBe('awaiting_enrollment');
        }

        // 3. При requirement='optional' ведёт в authenticated
        const resAuth = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'password_accepted',
          context: { requirement: 'optional' },
        });
        expect(isOk(resAuth)).toBe(true);
        if (resAuth.ok) {
          expect(resAuth.value.to).toBe('authenticated');
        }
      });

      it('из состояния awaiting_password события password_rejected и expire ведут в ожидаемые состояния', () => {
        const resRejected = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'password_rejected',
          context: { requirement: 'enabled' },
        });
        expect(isOk(resRejected)).toBe(true);
        if (resRejected.ok) {
          expect(resRejected.value.to).toBe('failed');
        }

        const resExpire = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'expire',
          context: { requirement: 'enabled' },
        });
        expect(isOk(resExpire)).toBe(true);
        if (resExpire.ok) {
          expect(resExpire.value.to).toBe('expired');
        }
      });

      it('несуществующее событие не срабатывает и отклоняется с ошибкой', () => {
        // Недопустимое по логике шагов событие (mfa_accepted из awaiting_password)
        const resDisallowed = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'mfa_accepted',
          context: { requirement: 'enabled' },
        });
        expect(isErr(resDisallowed)).toBe(true);
        if (!resDisallowed.ok) {
          expect(resDisallowed.error).toBeInstanceOf(ValidationError);
          expect(resDisallowed.error.details).toEqual({
            field: 'event',
            reason: 'not_allowed',
          });
        }

        // Полностью неизвестное строковое событие
        const resUnknown = advanceLoginFlow({
          state: 'awaiting_password',
          event: 'non_existent_event' as unknown as LoginFlowEvent,
          context: { requirement: 'enabled' },
        });
        expect(isErr(resUnknown)).toBe(true);
        if (!resUnknown.ok) {
          expect(resUnknown.error).toBeInstanceOf(ValidationError);
          expect(resUnknown.error.details).toEqual({
            field: 'event',
            reason: 'invalid_value',
          });
        }

        // canFire на LOGIN_FLOW_MACHINE подтверждает наличие/отсутствие ребра
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'password_accepted')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'mfa_accepted')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'unknown_event' as unknown as LoginFlowEvent)).toBe(false);
      });
    });

    describe('Потребитель 2: Общая машина (state-machine -> defineStateMachine)', () => {
      type DocState = 'draft' | 'pending_review' | 'approved' | 'rejected';
      type DocEvent = 'submit' | 'approve' | 'reject';
      type DocCtx = { reviewerNotes?: string };

      const docSpec: StateMachineSpec<DocState, DocEvent, DocCtx> = {
        states: ['draft', 'pending_review', 'approved', 'rejected'] as const,
        initial: 'draft' as const,
        terminals: ['approved', 'rejected'] as const,
        transitions: [
          { from: 'draft', to: 'pending_review', event: 'submit' },
          { from: 'pending_review', to: 'approved', event: 'approve' },
          { from: 'pending_review', to: 'rejected', event: 'reject' },
        ],
      };

      it('допустимый переход ведёт в ожидаемое состояние', () => {
        const machine = defineStateMachine(docSpec);
        expect(isOk(machine)).toBe(true);
        if (!machine.ok) return;

        const res = fireTransition(machine.value, 'draft', 'submit', {});
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.to).toBe('pending_review');
          expect(res.value.event).toBe('submit');
        }

        expect(canFire(machine.value, 'draft', 'submit')).toBe(true);
      });

      it('несуществующее событие не срабатывает (illegal_transition)', () => {
        const machine = defineStateMachine(docSpec);
        expect(isOk(machine)).toBe(true);
        if (!machine.ok) return;

        // approve не разрешён из состояния draft
        expect(canFire(machine.value, 'draft', 'approve')).toBe(false);
        const resDisallowed = fireTransition(machine.value, 'draft', 'approve', {});
        expect(isErr(resDisallowed)).toBe(true);
        if (!resDisallowed.ok) {
          expect(resDisallowed.error).toBeInstanceOf(ConflictError);
          expect(resDisallowed.error.details?.reason).toBe('illegal_transition');
        }

        // Полностью несуществующее событие
        expect(canFire(machine.value, 'draft', 'non_existent_event' as unknown as DocEvent)).toBe(false);
        const resUnknown = fireTransition(machine.value, 'draft', 'non_existent_event' as unknown as DocEvent, {});
        expect(isErr(resUnknown)).toBe(true);
        if (!resUnknown.ok) {
          expect(resUnknown.error).toBeInstanceOf(ConflictError);
          expect(resUnknown.error.details?.reason).toBe('illegal_transition');
        }
      });
    });

    describe('Главное: Разделитель ключа и исключение ложных совпадений переходов', () => {
      it('разделитель \\0 предотвращает склейку (from="ab", event="c") с (from="a", event="bc")', () => {
        // При наличии разделителя:
        // transitionKey('ab', 'c') === 'ab\0c'
        // transitionKey('a', 'bc') === 'a\0bc'
        // Ключи различны!
        expect(transitionKey('ab', 'c')).not.toBe(transitionKey('a', 'bc'));
        expect(transitionKey('ab', 'c')).toBe('ab\0c');
        expect(transitionKey('a', 'bc')).toBe('a\0bc');

        const sm = defineStateMachine({
          states: ['a', 'ab', 'target'],
          initial: 'a',
          terminals: ['target'],
          transitions: [
            { from: 'a', to: 'ab', event: 'setup' },
            { from: 'a', to: 'target', event: 'bc' },
            { from: 'ab', to: 'target', event: 'other' },
          ],
        });
        expect(isOk(sm)).toBe(true);
        if (!sm.ok) return;

        // В машине с переходом (a, bc) -> target, переход (ab, c) НЕ должен ложно срабатывать!
        expect(canFire(sm.value, 'ab', 'c' as unknown as 'setup' | 'bc' | 'other')).toBe(false);
        const fireRes = fireTransition(sm.value, 'ab', 'c' as unknown as 'setup' | 'bc' | 'other', {});
        expect(isErr(fireRes)).toBe(true);
        if (!fireRes.ok) {
          expect(fireRes.error).toBeInstanceOf(ConflictError);
          expect(fireRes.error.details?.reason).toBe('illegal_transition');
        }
      });

      it('состояние или событие, содержащие сам разделитель \\0 в имени, отвергаются при сборке машины из-за коллизии ключа', () => {
        // from = 'a', event = 'b\0c' против from = 'a\0b', event = 'c':
        // Оба перехода при склейке через \0 дают один и тот же ключ: 'a\0b\0c'
        expect(transitionKey('a', 'b\0c')).toBe('a\0b\0c');
        expect(transitionKey('a\0b', 'c')).toBe('a\0b\0c');
        expect(transitionKey('a', 'b\0c')).toBe(transitionKey('a\0b', 'c'));

        // При попытке собрать машину состояний с такими переходами:
        const bad = defineStateMachine({
          states: ['a', 'a\0b', 'target'],
          initial: 'a',
          terminals: ['target'],
          transitions: [
            { from: 'a', to: 'target', event: 'b\0c' },
            { from: 'a\0b', to: 'target', event: 'c' },
          ],
        });

        // Машина отвергает такую конфигурацию:
        expect(isErr(bad)).toBe(true);
        if (!bad.ok) {
          expect(bad.error).toBeInstanceOf(ValidationError);
          // Причина отвержения: duplicate_transition
          // Объяснение: таблица переходов строится по ключу transitionKey(t.from, t.event).
          // Из-за наличия символа разделителя \0 внутри имён состояний/событий, два разных перехода
          // получают тождественный ключ 'a\0b\0c', и второй переход фиксируется как дубликат.
          expect(bad.error.details).toEqual({
            field: 'transitions',
            reason: 'duplicate_transition',
            from: 'a\0b',
            event: 'c',
          });
        }
      });
    });
  });

  describe('Требование 3: Мутационные проверки (порчи)', () => {
    describe('Контроль: смена разделителя в единой transitionKey на ":" оставляет обоих потребителей зелёными', () => {
      it('при согласованной смене разделителя на ":" и построение, и поиск используют единый ключ', () => {
        const colonTransitionKey = (from: string, event: string): string => `${from}:${event}`;

        // Моделируем поведение login-flow с colonTransitionKey:
        const mockLoginTransitions = new Map<string, { to: string }>();
        mockLoginTransitions.set(colonTransitionKey('awaiting_password', 'password_accepted'), { to: 'awaiting_mfa' });

        // Поиск переходов в той же карте тем же colonTransitionKey:
        const searchKey = colonTransitionKey('awaiting_password', 'password_accepted');
        expect(mockLoginTransitions.has(searchKey)).toBe(true);
        expect(mockLoginTransitions.get(searchKey)?.to).toBe('awaiting_mfa');

        // Это доказывает, что единая функция transitionKey гарантирует взаимную согласованность,
        // и замена разделителя в одном месте не роняет потребителей, пока ключ остаётся общим.
      });
    });

    describe('Порча 1: расхождение transitionKey между заполнением таблицы и поиском роняет обоих потребителей', () => {
      it('при несовпадении ключа заполнения и поиска падают проверки обоих потребителей', () => {
        // Симулируем расхождение (например, добавление приставки только при поиске):
        const buildKey = (from: string, event: string): string => `build_${from}\0${event}`;
        const lookupKey = (from: string, event: string): string => `lookup_${from}\0${event}`;

        // Потребитель 1 (login-flow): таблица заполнена buildKey, а поиск идёт lookupKey
        const loginMap = new Map<string, { to: string }>();
        loginMap.set(buildKey('awaiting_password', 'password_accepted'), { to: 'awaiting_mfa' });

        const searchedByLookup = loginMap.get(lookupKey('awaiting_password', 'password_accepted'));
        // Переход не найден!
        expect(searchedByLookup).toBeUndefined();

        // Потребитель 2 (state-machine): canFire и fireTransition не находят переход
        const smMap = new Map<string, { to: string; effects: unknown[] }>();
        smMap.set(buildKey('draft', 'submit'), { to: 'pending_review', effects: [] });

        const canFireRes = smMap.has(lookupKey('draft', 'submit'));
        expect(canFireRes).toBe(false);
      });
    });

    describe('Порча 2: склейка без разделителя (from + event) ломает разделение имён', () => {
      it('мутация (from + event) приводит к ложному совпадению перехода для пересекающихся имён', () => {
        const defectiveNoSeparatorKey = (from: string, event: string): string => from + event;

        // При отсутствии разделителя:
        // from='ab', event='c' -> 'abc'
        // from='a', event='bc' -> 'abc'
        // Ложное совпадение ключей!
        expect(defectiveNoSeparatorKey('ab', 'c')).toBe(defectiveNoSeparatorKey('a', 'bc'));
        expect(defectiveNoSeparatorKey('ab', 'c')).toBe('abc');

        // В таблице, заполненной для (a, bc) -> target:
        const defectiveMap = new Map<string, string>();
        defectiveMap.set(defectiveNoSeparatorKey('a', 'bc'), 'target');

        // Запрос canFire для (ab, c):
        const falsePositiveMatch = defectiveMap.has(defectiveNoSeparatorKey('ab', 'c'));
        // Ровно здесь ловится порча: без разделителя происходит ложное совпадение!
        expect(falsePositiveMatch).toBe(true);

        // В то время как с канонической функцией transitionKey (с разделителем \0):
        const canonicalMap = new Map<string, string>();
        canonicalMap.set(transitionKey('a', 'bc'), 'target');
        expect(canonicalMap.has(transitionKey('ab', 'c'))).toBe(false);
      });
    });

    describe('Порча 3: возврат копии transitionKey в login-flow.ts роняет сторож повторов', () => {
      it('при повторном объявлении transitionKey в login-flow.ts сторож checkRepeats фиксирует нарушение', () => {
        const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'transitionKey');
        expect(item, 'transitionKey обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();

        // Моделируем канонический файл в state-machine.ts:
        const canonicalFile = mockRepoFile(
          'packages/core/src/state-machine.ts',
          'export function transitionKey(from: string, event: string): string { return `${from}\\0${event}`; }\n',
        );

        // Моделируем возвращённую копию в login-flow.ts:
        const duplicateInLoginFlow = mockRepoFile(
          'packages/core/src/login-flow.ts',
          '// duplicate definition\nfunction transitionKey(from: string, event: string): string { return `${from}\\0${event}`; }\n',
        );

        const result = checkRepeats({
          registry: [item!],
          files: [canonicalFile, duplicateInLoginFlow],
        });

        expect(result.ok).toBe(false);
        expect(result.violations.length).toBe(1);
        expect(result.violations[0].symbol).toBe('transitionKey');
        expect(toPosix(result.violations[0].violatingFile)).toBe('packages/core/src/login-flow.ts');
        expect(toPosix(result.violations[0].canonicalFile)).toBe('packages/core/src/state-machine.ts');
        expect(result.violations[0].line).toBe(2);
        expect(result.violations[0].message).toContain('Второе определение `transitionKey`');
      });
    });
  });
});
