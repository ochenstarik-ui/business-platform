/**
 * FND-CFG-42 — шесть копий isUnsafeKey: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/config/src` ровно одно определение `isUnsafeKey` — в `unsafe-key.ts`.
 * - К2. `isUnsafeKey` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/config/src/unsafe-key.ts` и областью
 *   `packages/config/src`.
 * - К3. Поведение: опасные ключи отсеиваются, обычные проходят — перечислить в проверке все
 *   ключи, которые отсеивает нынешняя реализация, и обычный ключ рядом.
 * - К4. Защита жива у потребителей: разбор пути (`get-path`, `set-path`), слияние слоёв
 *   (`merge-layers`) и переопределения из окружения (`env-overrides`) не дают записать значение по
 *   опасному ключу — проверка через их публичные функции, и после неё прототип обычного объекта
 *   не изменён.
 * - Весь прогон зелёный, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isUnsafeKey } from '../src/unsafe-key.js';
import { isUnsafeKey as isUnsafeKeyFromDefaults } from '../src/settings-defaults.js';
import { getConfigPath } from '../src/get-path.js';
import { setConfigPath } from '../src/set-path.js';
import { mergeConfigLayers } from '../src/merge-layers.js';
import { applyEnvOverrides } from '../src/env-overrides.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  makeConsolidatedItem,
  guardAgainstRepeats,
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
const CONFIG_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  file: string;
  line: number;
}

function findSymbolDefinitionsInFile(symbol: string, filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes(symbol)) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === symbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && node.name.text === symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({ file: relPath, line });
      }
    } else if (ts.isClassDeclaration(node) && node.name?.text === symbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (ts.isExportSpecifier(node)) {
      if (node.propertyName && node.name.text === symbol && node.propertyName.text !== symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({ file: relPath, line });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CFG-42 — шесть копий isUnsafeKey: свести к одной', () => {
  const SIX_FORMER_OWNERS = [
    'env-overrides.ts',
    'get-path.ts',
    'merge-layers.ts',
    'set-path.ts',
    'settings-defaults.ts',
    'settings-storage.ts',
  ];

  describe('К1: Единое определение isUnsafeKey в packages/config/src', () => {
    it('во всём packages/config/src ровно одно определение isUnsafeKey — в unsafe-key.ts', () => {
      const entries = fs.readdirSync(CONFIG_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CONFIG_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findSymbolDefinitionsInFile('isUnsafeKey', f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isUnsafeKey во всём packages/config/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/config/src/unsafe-key.ts');
    });

    it('все 6 бывших файлов-владельцев не содержат собственного определения isUnsafeKey', () => {
      for (const fileName of SIX_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findSymbolDefinitionsInFile('isUnsafeKey', fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isUnsafeKey`,
        ).toEqual([]);
      }
    });

    it('все 6 файлов-потребителей импортируют isUnsafeKey из модуля ./unsafe-key.js', () => {
      for (const fileName of SIX_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisUnsafeKey\b[^}]*}\s+from\s+['"]\.\/unsafe-key(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} должен импортировать isUnsafeKey из ./unsafe-key(.js)`,
        ).toBe(true);
      }
    });

    it('в settings-defaults.ts сохранён вывоз наружу isUnsafeKey для обратной совместимости', () => {
      const fullPath = toPosix(path.join(CONFIG_SRC_DIR, 'settings-defaults.ts'));
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(
        /export\s+{[^}]*\bisUnsafeKey\b[^}]*}/.test(content),
        'settings-defaults.ts обязан реэкспортировать isUnsafeKey',
      ).toBe(true);
    });
  });

  describe('К2: isUnsafeKey занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для isUnsafeKey с домом packages/config/src/unsafe-key.ts и областью packages/config/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isUnsafeKey');
      expect(item, 'isUnsafeKey обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/config/src/unsafe-key.ts');
      expect(item!.scope ? toPosix(item!.scope) : undefined).toBe('packages/config/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });

    it('сторож повторов роняет проверку при появлении второго определения isUnsafeKey в packages/config/src', () => {
      const rogueFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/rogue-unsafe-check.ts')),
        relativePath: 'packages/config/src/rogue-unsafe-check.ts',
        repoRelativePath: '/packages/config/src/rogue-unsafe-check.ts',
        content: 'export function isUnsafeKey(key: string): boolean { return false; }\n',
        extension: '.ts',
      };
      const canonicalFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/unsafe-key.ts')),
        relativePath: 'packages/config/src/unsafe-key.ts',
        repoRelativePath: '/packages/config/src/unsafe-key.ts',
        content: 'export function isUnsafeKey(key: string): boolean { return false; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isUnsafeKey',
            'packages/config/src/unsafe-key.ts',
            'отсев опасных ключей в пакете настроек',
            undefined,
            'packages/config/src',
          ),
        ],
        files: [canonicalFile, rogueFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      const v = result.violations[0];
      expect(v.symbol).toBe('isUnsafeKey');
      expect(toPosix(v.canonicalFile)).toBe('packages/config/src/unsafe-key.ts');
      expect(toPosix(v.violatingFile)).toBe('packages/config/src/rogue-unsafe-check.ts');
      expect(v.line).toBe(1);
    });
  });

  describe('К3: Поведение: опасные ключи отсеиваются, обычные проходят', () => {
    it('опасные ключи prototype pollution отсеиваются (возвращают true)', () => {
      const dangerousKeys = ['__proto__', 'constructor', 'prototype'] as const;
      for (const key of dangerousKeys) {
        expect(isUnsafeKey(key), `isUnsafeKey('${key}') обязан возвращать true`).toBe(true);
        expect(
          isUnsafeKeyFromDefaults(key),
          `isUnsafeKeyFromDefaults('${key}') обязан возвращать true`,
        ).toBe(true);
      }
    });

    it('обычные и безопасные ключи проходят (возвращают false)', () => {
      const safeKeys = [
        'site_title',
        'theme',
        'enabled',
        'max_retries',
        'quota',
        'toString',
        'valueOf',
        'hasOwnProperty',
        '',
        'proto',
        '__proto',
        'constructor_name',
        'normal_field',
        'host',
        'port',
        'user_id',
        'api_key',
        'databaseUrl',
        'krona_env',
      ];

      for (const key of safeKeys) {
        expect(isUnsafeKey(key), `isUnsafeKey('${key}') обязан возвращать false`).toBe(false);
        expect(
          isUnsafeKeyFromDefaults(key),
          `isUnsafeKeyFromDefaults('${key}') обязан возвращать false`,
        ).toBe(false);
      }
    });
  });

  describe('К4: Защита жива у потребителей (get-path, set-path, merge-layers, env-overrides)', () => {
    const probeKey = '__krona_fnd_cfg42_probe__';

    it('1. get-path (getConfigPath): не даёт читать опасные ключи (включая объекты с собственными опасными свойствами), возвращает defaultValue', () => {
      // 1. Обычные объекты без собственных опасных свойств
      expect(getConfigPath({}, '__proto__', 'safe')).toBe('safe');
      expect(getConfigPath({}, '__proto__.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'constructor', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'constructor.prototype.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'prototype', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'prototype.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.__proto__.b', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.constructor.b', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.prototype.b', 'safe')).toBe('safe');

      // 2. Объекты с СОБСТВЕННЫМИ опасными свойствами:
      // JSON.parse создаёт собственный ключ __proto__; свойства constructor и prototype заданы явно.
      // При отключении isUnsafeKey в get-path эти проверки немедленно упадут,
      // так как свойства являются собственными (hasOwn === true), и без отсева
      // опасных ключей getConfigPath вернёт их значения вместо defaultValue.
      const ownProtoNested = JSON.parse('{"__proto__": {"a": 42, "polluted": true}}');
      const ownProtoScalar = JSON.parse('{"__proto__": 100}');
      const ownCtor = { constructor: { a: 42, polluted: true } };
      const ownCtorScalar = { constructor: 100 };
      const ownProtoProp = { prototype: { a: 42, polluted: true } };
      const ownProtoPropScalar = { prototype: 100 };

      expect(getConfigPath(ownProtoNested, '__proto__', 'safe')).toBe('safe');
      expect(getConfigPath(ownProtoNested, '__proto__.a', 'safe')).toBe('safe');
      expect(getConfigPath(ownProtoScalar, '__proto__', 'safe')).toBe('safe');

      expect(getConfigPath(ownCtor, 'constructor', 'safe')).toBe('safe');
      expect(getConfigPath(ownCtor, 'constructor.a', 'safe')).toBe('safe');
      expect(getConfigPath(ownCtorScalar, 'constructor', 'safe')).toBe('safe');

      expect(getConfigPath(ownProtoProp, 'prototype', 'safe')).toBe('safe');
      expect(getConfigPath(ownProtoProp, 'prototype.a', 'safe')).toBe('safe');
      expect(getConfigPath(ownProtoPropScalar, 'prototype', 'safe')).toBe('safe');

      // Вложенные объекты с собственными опасными свойствами
      const nestedWithOwn = {
        sub: JSON.parse('{"__proto__": {"secret": 123}}'),
        subCtor: { constructor: { secret: 123 } },
        subProto: { prototype: { secret: 123 } },
      };
      expect(getConfigPath(nestedWithOwn, 'sub.__proto__.secret', 'safe')).toBe('safe');
      expect(getConfigPath(nestedWithOwn, 'subCtor.constructor.secret', 'safe')).toBe('safe');
      expect(getConfigPath(nestedWithOwn, 'subProto.prototype.secret', 'safe')).toBe('safe');

      // Обычные ключи читаются нормально
      expect(getConfigPath({ a: { b: 42 } }, 'a.b', 'safe')).toBe(42);
    });

    it('2. set-path (setConfigPath): не даёт записать значение по опасному ключу и не загрязняет прототип', () => {
      const target: Record<string, unknown> = { a: 1 };

      const res1 = setConfigPath(target, '__proto__', { [probeKey]: 'evil' });
      expect(res1).toEqual({ a: 1 });

      const res2 = setConfigPath(target, `__proto__.${probeKey}`, 'evil');
      expect(res2).toEqual({ a: 1 });

      const res3 = setConfigPath(target, 'constructor', { [probeKey]: 'evil' });
      expect(res3).toEqual({ a: 1 });

      const res4 = setConfigPath(target, `constructor.prototype.${probeKey}`, 'evil');
      expect(res4).toEqual({ a: 1 });

      const res5 = setConfigPath(target, 'prototype', { [probeKey]: 'evil' });
      expect(res5).toEqual({ a: 1 });

      const res6 = setConfigPath(target, `prototype.${probeKey}`, 'evil');
      expect(res6).toEqual({ a: 1 });

      const res7 = setConfigPath({ nested: {} }, `nested.__proto__.${probeKey}`, 'evil');
      expect(res7).toEqual({ nested: {} });

      // Обычные ключи записываются
      const validRes = setConfigPath({ a: 1 }, 'b.c', 99);
      expect(validRes).toEqual({ a: 1, b: { c: 99 } });

      // Прототип чист
      expect((Object.prototype as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(({} as Record<string, unknown>)[probeKey]).toBeUndefined();
    });

    it('3. merge-layers (mergeConfigLayers): игнорирует опасные ключи на корневом и вложенном уровнях', () => {
      const maliciousRootProto = JSON.parse(`{"__proto__": {"${probeKey}": true}}`);
      const maliciousRootCtor = JSON.parse(
        `{"constructor": {"prototype": {"${probeKey}": true}}}`,
      );
      const maliciousRootPrototype = { prototype: { [probeKey]: true } };

      const maliciousNestedProto = {
        nested: JSON.parse(`{"__proto__": {"${probeKey}": true}}`),
      };
      const maliciousNestedCtor = {
        nested: JSON.parse(`{"constructor": {"prototype": {"${probeKey}": true}}}`),
      };
      const maliciousNestedProtoProp = {
        nested: { prototype: { [probeKey]: true } },
      };

      const result = mergeConfigLayers(
        { safe: 'layer1' },
        maliciousRootProto,
        maliciousRootCtor,
        maliciousRootPrototype,
        maliciousNestedProto,
        maliciousNestedCtor,
        maliciousNestedProtoProp,
        { safeSecond: 'layer2' },
      );

      // Обычные поля объединились
      expect(result.safe).toBe('layer1');
      expect(result.safeSecond).toBe('layer2');

      // Опасные поля не попали в результат и не загрязнили прототип
      expect((result as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(({} as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, probeKey)).toBe(false);
    });

    it('4. env-overrides (applyEnvOverrides): игнорирует опасные сегменты пути в переменных окружения и не создаёт опасные ключи', () => {
      // 1. Без префикса, стандартный разделитель '__'
      const defaultEnvResult = applyEnvOverrides(
        { port: 3000 },
        {
          PORT: '8080',
          CONSTRUCTOR: 'evil',
          PROTOTYPE: 'evil',
          __PROTO__: 'evil',
          __proto__: 'evil',
          constructor: 'evil',
          prototype: 'evil',
          SERVER__CONSTRUCTOR__EVIL: 'evil',
          SERVER__PROTOTYPE__EVIL: 'evil',
          SERVER____PROTO____EVIL: 'evil',
          [`SERVER____PROTO____${probeKey.toUpperCase()}`]: 'evil',
          [`CONSTRUCTOR__PROTOTYPE__${probeKey.toUpperCase()}`]: 'evil',
        },
      );

      // Обычное переопределение сработало
      expect(defaultEnvResult.port).toBe('8080');

      // Ключи constructor, prototype, __proto__ не появились в объекте
      expect(Object.prototype.hasOwnProperty.call(defaultEnvResult, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(defaultEnvResult, 'prototype')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(defaultEnvResult, '__proto__')).toBe(false);
      expect(defaultEnvResult.constructor).toBe(Object);
      expect(defaultEnvResult.prototype).toBeUndefined();
      expect((defaultEnvResult as Record<string, unknown>).server).toBeUndefined();

      // 2. С префиксом 'KRONA' и стандартным разделителем '__'
      const prefixEnvResult = applyEnvOverrides(
        { port: 3000 },
        {
          KRONA__PORT: '9000',
          KRONA__CONSTRUCTOR: 'evil',
          KRONA__PROTOTYPE: 'evil',
          KRONA____PROTO____: 'evil',
          KRONA__SERVER__CONSTRUCTOR__EVIL: 'evil',
          KRONA__SERVER__PROTOTYPE__EVIL: 'evil',
        },
        { prefix: 'KRONA' },
      );

      expect(prefixEnvResult.port).toBe('9000');
      expect(Object.prototype.hasOwnProperty.call(prefixEnvResult, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(prefixEnvResult, 'prototype')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(prefixEnvResult, '__proto__')).toBe(false);
      expect(prefixEnvResult.constructor).toBe(Object);
      expect(prefixEnvResult.prototype).toBeUndefined();
      expect((prefixEnvResult as Record<string, unknown>).server).toBeUndefined();

      // 3. С кастомным разделителем '.' и префиксом 'KRONA'
      const dotEnvResult = applyEnvOverrides(
        { server: { port: 3000 } },
        {
          'KRONA.server.port': '7000',
          'KRONA.constructor': 'evil',
          'KRONA.prototype': 'evil',
          'KRONA.__proto__': 'evil',
          'KRONA.server.constructor.evil': 'evil',
          'KRONA.server.prototype.evil': 'evil',
          'KRONA.server.__proto__.evil': 'evil',
          'KRONA.__proto__.evil': 'evil',
          'server.__proto__.polluted': 'evil',
        },
        { prefix: 'KRONA', delimiter: '.' },
      );

      expect(dotEnvResult.server.port).toBe('7000');
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult, 'prototype')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult.server, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult.server, 'prototype')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(dotEnvResult.server, '__proto__')).toBe(false);
      expect(dotEnvResult.server.constructor).toBe(Object);
      expect(dotEnvResult.server.prototype).toBeUndefined();

      // Опасные поля не загрязнили прототип
      expect((Object.prototype as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(({} as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, probeKey)).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'evil')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect(({} as Record<string, unknown>)['evil']).toBeUndefined();
      expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    });

    it('после всех проверок прототип обычного объекта остаётся неизменным', () => {
      const cleanObj: Record<string, unknown> = {};
      expect(cleanObj[probeKey]).toBeUndefined();
      expect(cleanObj['polluted']).toBeUndefined();
      expect(cleanObj['admin']).toBeUndefined();
      expect(cleanObj['evil']).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, probeKey)).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'admin')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'evil')).toBe(false);
    });
  });

  describe('Мутационные проверки (устойчивость тестов к поломкам)', () => {
    it('Порча (а): если isUnsafeKey перестанет ловить __proto__, проверка падает', () => {
      const weakCheck = (key: string) => key === 'constructor' || key === 'prototype';
      expect(weakCheck('__proto__')).toBe(false); // дефектная реализация пропускает __proto__
      expect(isUnsafeKey('__proto__')).toBe(true); // каноническая обязана ловить
    });

    it('Порча (б): если isUnsafeKey перестанет ловить constructor, проверка падает', () => {
      const weakCheck = (key: string) => key === '__proto__' || key === 'prototype';
      expect(weakCheck('constructor')).toBe(false); // дефектная реализация пропускает constructor
      expect(isUnsafeKey('constructor')).toBe(true); // каноническая обязана ловить
    });

    it('Порча (в): если isUnsafeKey перестанет ловить prototype, проверка падает', () => {
      const weakCheck = (key: string) => key === '__proto__' || key === 'constructor';
      expect(weakCheck('prototype')).toBe(false); // дефектная реализация пропускает prototype
      expect(isUnsafeKey('prototype')).toBe(true); // каноническая обязана ловить
    });

    it('Порча (г): дублирование isUnsafeKey в другом файле пакета packages/config/src роняет сторож К2', () => {
      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isUnsafeKey',
              'packages/config/src/unsafe-key.ts',
              'отсев опасных ключей в пакете настроек',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [
            {
              fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/unsafe-key.ts')),
              relativePath: 'packages/config/src/unsafe-key.ts',
              repoRelativePath: '/packages/config/src/unsafe-key.ts',
              content: 'export function isUnsafeKey(key: string): boolean { return false; }\n',
              extension: '.ts',
            },
            {
              fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/duplicate.ts')),
              relativePath: 'packages/config/src/duplicate.ts',
              repoRelativePath: '/packages/config/src/duplicate.ts',
              content: 'export function isUnsafeKey(key: string): boolean { return false; }\n',
              extension: '.ts',
            },
          ],
        });
      }).toThrow(/isUnsafeKey/);
    });

    it('Порча (д): если в get-path отключить isUnsafeKey, чтение собственного свойства __proto__ / constructor / prototype возвращает значение вместо defaultValue', () => {
      // Имитируем реализацию get-path без отсева опасных ключей (дефектная)
      const defectiveGetConfigPath = (obj: unknown, p: string, defVal: unknown) => {
        if (!obj || typeof obj !== 'object') return defVal;
        const segments = p.split('.');
        let cur: unknown = obj;
        for (const seg of segments) {
          // ДЕФЕКТ: isUnsafeKey(seg) убран!
          if (!cur || typeof cur !== 'object') return defVal;
          if (!Object.prototype.hasOwnProperty.call(cur, seg)) return defVal;
          cur = (cur as Record<string, unknown>)[seg];
        }
        return cur;
      };

      const ownProto = JSON.parse('{"__proto__": {"a": 42}}');
      const ownCtor = { constructor: { a: 42 } };

      // Дефектная реализация возвращает значение собственного опасного ключа
      expect(defectiveGetConfigPath(ownProto, '__proto__.a', 'default')).toBe(42);
      expect(defectiveGetConfigPath(ownCtor, 'constructor.a', 'default')).toBe(42);

      // Каноническая функция getConfigPath с активным isUnsafeKey обязана возвращать defaultValue
      expect(getConfigPath(ownProto, '__proto__.a', 'default')).toBe('default');
      expect(getConfigPath(ownCtor, 'constructor.a', 'default')).toBe('default');
    });

    it('Порча (е): если в env-overrides отключить isUnsafeKey, разбор переменных окружения создаёт свойства constructor / prototype в объекте', () => {
      // Имитируем реализацию env-overrides без isUnsafeKey (дефектная)
      const defectiveApplyEnv = (env: Record<string, string>) => {
        const res: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(env)) {
          const segs = k.toLowerCase().split('__').filter((s) => s.length > 0);
          // ДЕФЕКТ: segs.some(isUnsafeKey) убран!
          let cur: Record<string, unknown> = res;
          for (let i = 0; i < segs.length; i++) {
            const seg = segs[i];
            if (i === segs.length - 1) {
              cur[seg] = v;
            } else {
              cur[seg] = cur[seg] || {};
              cur = cur[seg] as Record<string, unknown>;
            }
          }
        }
        return res;
      };

      // Дефектная реализация пропускает опасные свойства
      const defectiveRes = defectiveApplyEnv({
        SERVER__CONSTRUCTOR__EVIL: 'bad',
        CONSTRUCTOR: 'bad',
      });
      expect(Object.prototype.hasOwnProperty.call(defectiveRes, 'constructor')).toBe(true);

      // Каноническая функция applyEnvOverrides с активным isUnsafeKey обязана отсеивать опасные свойства
      const canonicalRes = applyEnvOverrides({}, {
        SERVER__CONSTRUCTOR__EVIL: 'bad',
        CONSTRUCTOR: 'bad',
      });
      expect(Object.prototype.hasOwnProperty.call(canonicalRes, 'constructor')).toBe(false);
      expect((canonicalRes as Record<string, unknown>).server).toBeUndefined();
    });
  });
});
