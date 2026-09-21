/**
 * FND-CORE-80 — восемь копий `deepFreeze` в ядре: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/core/src` ровно одно определение `deepFreeze` — в `deep-freeze.ts`.
 * - К2. `deepFreeze` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/deep-freeze.ts`.
 * - К3. Поведение прямыми проверками:
 *   - вложенные объекты и массивы заморожены;
 *   - ключи-символы обходятся;
 *   - цикл (`a.self = a`) не зацикливает;
 *   - примитив и `null` возвращаются как есть;
 *   - уже замороженный ребёнок не обходится (его дети остаются как были).
 * - К4. Результаты хотя бы двух из восьми потребителей (например, `entity-schema` и
 *   `delivery-batch`) по-прежнему глубоко заморожены — проверка через их публичные функции.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { deepFreeze } from '../src/deep-freeze.js';
import {
  buildEntitySchema,
  createDeliveryRecord,
  selectDeliveryBatch,
  validateEntityRecord,
  generateUlid,
  isOk,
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

function findDeepFreezeDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('deepFreeze')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'deepFreeze') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'deepFreeze'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-80 — сведение deepFreeze к одному модулю packages/core/src/deep-freeze.ts', () => {
  describe('К1: Единое определение deepFreeze в packages/core/src', () => {
    const EIGHT_FORMER_OWNERS = [
      'delivery-batch.ts',
      'entity-schema-diff.ts',
      'entity-schema.ts',
      'module-entity-plan.ts',
      'module-field-plan.ts',
      'module-install-summary.ts',
      'entity-record.ts',
      'entity-record-migrate.ts',
    ];

    it('во всём packages/core/src ровно одно определение deepFreeze — в deep-freeze.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findDeepFreezeDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение deepFreeze во всём core/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/core/src/deep-freeze.ts');
    });

    it('все восемь бывших владельцев копий не имеют собственного определения deepFreeze', () => {
      for (const fileName of EIGHT_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findDeepFreezeDefinitionsInFile(fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения deepFreeze`,
        ).toEqual([]);
      }
    });

    it('публичный вход ядра packages/core/src/index.ts НЕ экспортирует deepFreeze (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(indexContent.includes('deepFreeze')).toBe(false);
    });

    it('packages/config/src/freeze-deep.ts не затронут и существует независимо', () => {
      const configFreezePath = toPosix(path.join(REPO_ROOT, 'packages/config/src/freeze-deep.ts'));
      expect(fs.existsSync(configFreezePath)).toBe(true);
    });
  });

  describe('К2: deepFreeze занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для deepFreeze с домом packages/core/src/deep-freeze.ts', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'deepFreeze');
      expect(item, 'deepFreeze обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/deep-freeze.ts');
      expect(item!.description.length).toBeGreaterThan(0);
    });
  });

  describe('К3: Поведение deepFreeze прямыми проверками', () => {
    describe('Примитивы и null/undefined возвращаются как есть', () => {
      it('возвращает строки без изменений', () => {
        expect(deepFreeze('hello')).toBe('hello');
        expect(deepFreeze('')).toBe('');
      });

      it('возвращает числа без изменений, включая граничные значения', () => {
        expect(deepFreeze(42)).toBe(42);
        expect(deepFreeze(0)).toBe(0);
        expect(deepFreeze(-0)).toBe(-0);
        expect(deepFreeze(3.14159)).toBe(3.14159);
        expect(deepFreeze(Infinity)).toBe(Infinity);
        expect(deepFreeze(-Infinity)).toBe(-Infinity);
        expect(Number.isNaN(deepFreeze(NaN))).toBe(true);
      });

      it('возвращает булевы значения без изменений', () => {
        expect(deepFreeze(true)).toBe(true);
        expect(deepFreeze(false)).toBe(false);
      });

      it('возвращает null и undefined без изменений', () => {
        expect(deepFreeze(null)).toBeNull();
        expect(deepFreeze(undefined)).toBeUndefined();
      });

      it('возвращает bigint без изменений', () => {
        expect(deepFreeze(0n)).toBe(0n);
        expect(deepFreeze(100n)).toBe(100n);
        expect(deepFreeze(-999999999999999999n)).toBe(-999999999999999999n);
      });

      it('возвращает символы без изменений', () => {
        const sym = Symbol('core-test');
        expect(deepFreeze(sym)).toBe(sym);
        const symFor = Symbol.for('krona.core.deepFreeze');
        expect(deepFreeze(symFor)).toBe(symFor);
      });
    });

    describe('Вложенные объекты и массивы заморожены', () => {
      it('замораживает простой плоский объект на месте и возвращает ту же ссылку', () => {
        const obj = { host: 'localhost', port: 8080 };
        const result = deepFreeze(obj);

        expect(result).toBe(obj);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(obj)).toBe(true);
      });

      it('замораживает пустой объект', () => {
        const empty = {};
        const result = deepFreeze(empty);
        expect(result).toBe(empty);
        expect(Object.isFrozen(result)).toBe(true);
      });

      it('замораживает объект с прототипом null (Object.create(null))', () => {
        const nullProto = Object.create(null) as Record<string, unknown>;
        nullProto.name = 'custom';
        nullProto.nested = { step: 1 };

        const result = deepFreeze(nullProto);
        expect(result).toBe(nullProto);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.nested)).toBe(true);
      });

      it('рекурсивно замораживает многоуровневые вложенные объекты', () => {
        const deepObj = {
          level1: {
            level2: {
              level3: {
                level4: {
                  val: 'deep',
                },
              },
            },
          },
        };

        const result = deepFreeze(deepObj);
        expect(result).toBe(deepObj);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.level1)).toBe(true);
        expect(Object.isFrozen(result.level1.level2)).toBe(true);
        expect(Object.isFrozen(result.level1.level2.level3)).toBe(true);
        expect(Object.isFrozen(result.level1.level2.level3.level4)).toBe(true);

        expect(() => {
          (result.level1.level2.level3.level4 as Record<string, unknown>).val = 'changed';
        }).toThrow(TypeError);
      });

      it('замораживает пустой массив', () => {
        const arr: number[] = [];
        const result = deepFreeze(arr);
        expect(result).toBe(arr);
        expect(Object.isFrozen(result)).toBe(true);
      });

      it('замораживает массив примитивов и запрещает модификацию', () => {
        const list = [1, 2, 3];
        const result = deepFreeze(list);
        expect(result).toBe(list);
        expect(Object.isFrozen(result)).toBe(true);

        expect(() => {
          result.push(4);
        }).toThrow(TypeError);
        expect(() => {
          result[0] = 99;
        }).toThrow(TypeError);
      });

      it('замораживает массив объектов и каждый объект внутри него', () => {
        const items = [
          { id: '1', title: 'First' },
          { id: '2', title: 'Second', meta: { count: 10 } },
        ];

        const result = deepFreeze(items);
        expect(result).toBe(items);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result[0])).toBe(true);
        expect(Object.isFrozen(result[1])).toBe(true);
        expect(Object.isFrozen(result[1].meta)).toBe(true);

        expect(() => {
          (result[0] as Record<string, unknown>).title = 'Hacked';
        }).toThrow(TypeError);
        expect(() => {
          (result[1].meta as Record<string, unknown>).count = 20;
        }).toThrow(TypeError);
      });

      it('рекурсивно замораживает вложенные массивы', () => {
        const matrix = [
          [1, 2],
          [3, [4, 5]],
        ];
        const result = deepFreeze(matrix);
        expect(result).toBe(matrix);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result[0])).toBe(true);
        expect(Object.isFrozen(result[1])).toBe(true);
        expect(Object.isFrozen(result[1][1])).toBe(true);
      });

      it('замораживает функции-свойства внутри объекта', () => {
        const fn = () => 'test';
        const obj = { run: fn, nested: { helper: fn } };

        const result = deepFreeze(obj);
        expect(result).toBe(obj);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.run)).toBe(true);
        expect(Object.isFrozen(result.nested)).toBe(true);
        expect(Object.isFrozen(result.nested.helper)).toBe(true);
      });

      it('замораживает сложную смешанную структуру объектов и массивов', () => {
        const config = {
          entities: [
            {
              name: 'invoice',
              fields: [
                { key: 'amount', type: 'money' },
                { key: 'status', type: 'text' },
              ],
              indexes: ['status'],
            },
          ],
        };

        const result = deepFreeze(config);
        expect(result).toBe(config);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.entities)).toBe(true);
        expect(Object.isFrozen(result.entities[0])).toBe(true);
        expect(Object.isFrozen(result.entities[0].fields)).toBe(true);
        expect(Object.isFrozen(result.entities[0].fields[0])).toBe(true);
        expect(Object.isFrozen(result.entities[0].fields[1])).toBe(true);
        expect(Object.isFrozen(result.entities[0].indexes)).toBe(true);
      });
    });

    describe('Ключи-символы обходятся', () => {
      it('обходит строковые и символьные ключи через Reflect.ownKeys', () => {
        const symKey = Symbol('secretData');
        const nested = { secret: '42' };
        const obj = {
          name: 'visible',
          [symKey]: nested,
        };

        const result = deepFreeze(obj);
        expect(result).toBe(obj);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result[symKey])).toBe(true);

        expect(() => {
          (result[symKey] as Record<string, unknown>).secret = '100';
        }).toThrow(TypeError);
      });

      it('замораживает вложенные массивы под символьными ключами', () => {
        const symArr = Symbol('items');
        const obj = {
          [symArr]: [{ code: 'X' }, { code: 'Y' }],
        };

        const result = deepFreeze(obj);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result[symArr])).toBe(true);
        expect(Object.isFrozen(result[symArr][0])).toBe(true);
        expect(Object.isFrozen(result[symArr][1])).toBe(true);
      });
    });

    describe('Цикл (a.self = a) не зацикливает (WeakSet visited)', () => {
      it('корректно обрабатывает непосредственную циклическую ссылку на себя', () => {
        interface SelfRef {
          id: string;
          self?: SelfRef;
        }
        const a: SelfRef = { id: 'cyclic-node' };
        a.self = a;

        expect(() => deepFreeze(a)).not.toThrow();
        expect(Object.isFrozen(a)).toBe(true);
        expect(Object.isFrozen(a.self)).toBe(true);
        expect(a.self).toBe(a);
      });

      it('корректно обрабатывает взаимно-циклические ссылки (A -> B -> A)', () => {
        interface NodeA {
          name: string;
          partner?: NodeB;
        }
        interface NodeB {
          name: string;
          partner?: NodeA;
        }

        const a: NodeA = { name: 'NodeA' };
        const b: NodeB = { name: 'NodeB' };
        a.partner = b;
        b.partner = a;

        expect(() => deepFreeze(a)).not.toThrow();
        expect(Object.isFrozen(a)).toBe(true);
        expect(Object.isFrozen(b)).toBe(true);
        expect(a.partner).toBe(b);
        expect(b.partner).toBe(a);
      });

      it('корректно обрабатывает циклические ссылки в массивах', () => {
        const arr: unknown[] = [1, 2];
        arr.push(arr);

        expect(() => deepFreeze(arr)).not.toThrow();
        expect(Object.isFrozen(arr)).toBe(true);
        expect(arr[2]).toBe(arr);
      });

      it('корректно обрабатывает ромбовидные повторные ссылки (DAG)', () => {
        const sharedLeaf = { value: 999 };
        const root = {
          left: { child: sharedLeaf },
          right: { child: sharedLeaf },
          direct: sharedLeaf,
        };

        expect(() => deepFreeze(root)).not.toThrow();
        expect(Object.isFrozen(root)).toBe(true);
        expect(Object.isFrozen(root.left)).toBe(true);
        expect(Object.isFrozen(root.right)).toBe(true);
        expect(Object.isFrozen(sharedLeaf)).toBe(true);
        expect(root.left.child).toBe(sharedLeaf);
        expect(root.right.child).toBe(sharedLeaf);
      });
    });

    describe('Уже замороженный ребёнок не обходится (поведение всех 8 копий)', () => {
      it('если ребёнок уже заморожен, его потомки остаются как были (не обходятся)', () => {
        const grandChild = { mutableField: 'initial' };
        const child = Object.freeze({ grandChild });

        expect(Object.isFrozen(child)).toBe(true);
        expect(Object.isFrozen(grandChild)).toBe(false);

        const parent = { child, otherChild: { willBeFrozen: 1 } };
        const result = deepFreeze(parent);

        expect(result).toBe(parent);
        expect(Object.isFrozen(result)).toBe(true);
        expect(Object.isFrozen(result.otherChild)).toBe(true);
        expect(Object.isFrozen(result.child)).toBe(true);

        // Ключевой инвариант: grandChild НЕ был заморожен, так как child уже был заморожен
        expect(Object.isFrozen(result.child.grandChild)).toBe(false);

        // grandChild по-прежнему можно модифицировать без ошибки
        result.child.grandChild.mutableField = 'updated';
        expect(result.child.grandChild.mutableField).toBe('updated');
      });

      it('если элемент-массив уже заморожен, его элементы-объекты не обходятся', () => {
        const item = { flag: true };
        const frozenArray = Object.freeze([item]);

        expect(Object.isFrozen(frozenArray)).toBe(true);
        expect(Object.isFrozen(item)).toBe(false);

        const container = { items: frozenArray };
        deepFreeze(container);

        expect(Object.isFrozen(container)).toBe(true);
        expect(Object.isFrozen(item)).toBe(false);

        item.flag = false;
        expect(item.flag).toBe(false);
      });
    });
  });

  describe('К4: Результаты потребителей по-прежнему глубоко заморожены (через их публичные функции)', () => {
    it('Потребитель 1: buildEntitySchema возвращает глубоко замороженную схему', () => {
      const res = buildEntitySchema(
        'customer',
        [{ key: 'name', type: 'text', label: 'Customer Name', required: true }],
        [{ key: 'email', type: 'text', label: 'Email Address' }],
      );

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.fields)).toBe(true);
        for (const f of res.value.fields) {
          expect(Object.isFrozen(f)).toBe(true);
          expect(Object.isFrozen(f.definition)).toBe(true);
        }

        expect(() => {
          (res.value as Record<string, unknown>).hacked = true;
        }).toThrow(TypeError);
      }
    });

    it('Потребитель 2: selectDeliveryBatch возвращает глубоко замороженный пакет', () => {
      const rec = createDeliveryRecord({
        id: generateUlid(),
        eventId: generateUlid(),
        partitionKey: 'partition-one',
        endpointId: 'ep-test',
        attemptCount: 0,
        maxAttempts: 3,
        status: 'pending',
        scheduledAt: 1000,
        createdAt: 1000,
        updatedAt: 1000,
      });

      expect(isOk(rec)).toBe(true);
      if (isOk(rec)) {
        const batchRes = selectDeliveryBatch({
          records: [rec.value],
          nowMs: 2000,
          limit: 10,
        });

        expect(isOk(batchRes)).toBe(true);
        if (isOk(batchRes)) {
          expect(Object.isFrozen(batchRes.value)).toBe(true);
          expect(Object.isFrozen(batchRes.value.selected)).toBe(true);
          expect(Object.isFrozen(batchRes.value.blockedPartitions)).toBe(true);
          for (const item of batchRes.value.selected) {
            expect(Object.isFrozen(item)).toBe(true);
          }

          expect(() => {
            (batchRes.value.selected as unknown[]).push(rec.value);
          }).toThrow(TypeError);
        }
      }
    });

    it('Потребитель 3: validateEntityRecord возвращает глубоко замороженный результат', () => {
      const schema = {
        entity: 'order',
        fields: [
          { key: 'code', type: 'text' as const, label: 'Code', required: true, system: false },
          { key: 'opt', type: 'text' as const, label: 'Optional', required: false, system: false },
        ],
      };

      const validated = validateEntityRecord(schema, { code: 'ORD-123' });
      expect(isOk(validated)).toBe(true);
      if (isOk(validated)) {
        expect(Object.isFrozen(validated.value)).toBe(true);
        expect(Object.isFrozen(validated.value.values)).toBe(true);
        expect(Object.isFrozen(validated.value.missingOptional)).toBe(true);

        expect(() => {
          (validated.value.values as Record<string, unknown>).code = 'MUTATED';
        }).toThrow(TypeError);
      }
    });
  });
});
