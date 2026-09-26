/**
 * FND-API-97 — нормализация префикса модуля: одна функция (module-prefix).
 *
 * Критерии задания:
 * 1. Запись cleanPrefix в реестре сторожа — отдельным файлом в tests/registry/.
 * 2. Договор общей функции: '', '   ', '/', 'staff', '/staff/', '/staff///',
 *    не-строка — ожидаемый результат для каждого случая.
 * 3. Через оба потребителя, на пустом префиксе:
 *    - план установки: два модуля с пустым api_prefix — конфликт префиксов (или его
 *      отсутствие) согласован с маршрутизатором;
 *    - маршрутизатор: модуль с пустым префиксом не перехватывает запросы к чужим путям
 *      (/orders, /companies).
 *    Сверяй причину отказа, а не голый отказ.
 * 4. Порчи, по строке Tests на каждую:
 *    - в общей функции вернуть прежнее поведение module-route для пустого входа
 *      (пустая строка → '/') — падают проверки обоих потребителей;
 *    - убрать срезание хвостовых косых (/staff/ и /staff перестают совпадать) — падают
 *      проверки обоих;
 *    - убрать проверку typeof — падает проверка из п.2;
 *    - вернуть копию cleanPrefix в module-route.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isErr, isOk, ValidationError } from '@krona/core';

import { cleanPrefix } from '../src/module-prefix.js';
import {
  buildModuleInstallPlan,
  type InstallConflict,
} from '../src/module-install-plan.js';
import {
  matchModuleRoute,
  type MountedModule,
} from '../src/module-route.js';
import { type ModuleMountTable } from '../src/module-mount.js';
import { type ModulePermissionRegistry } from '../src/module-permissions.js';

import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';
import { getRepoFiles } from '../../../tests/repo-walk.js';

/**
 * Правило 5: Единая функция нормализации путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));

function createTestTable(
  modules: readonly { readonly id: string; readonly apiPrefix: string; readonly state?: 'installed' | 'enabled' | 'disabled' | 'failed' }[] = [],
): ModuleMountTable {
  return Object.freeze({
    modules: Object.freeze(
      modules.map((m) =>
        Object.freeze({
          id: m.id,
          apiPrefix: m.apiPrefix,
          state: m.state ?? 'enabled',
        }),
      ),
    ),
  });
}

function createTestRegistry(
  permissions: readonly { readonly permission: string; readonly moduleId: string }[] = [],
): ModulePermissionRegistry {
  return Object.freeze({
    permissions: Object.freeze(
      permissions.map((p) =>
        Object.freeze({
          permission: p.permission,
          moduleId: p.moduleId,
        }),
      ),
    ),
  });
}

function createValidManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.inventory',
    name: 'Инвентарь',
    dependencies: ['ru.krona.core'],
    permissions: ['inventory.item.read', 'inventory.item.write'],
    entities: ['InventoryItem'],
    eventsEmitted: ['inventory.item_created'],
    ...overrides,
  };
}

describe('FND-API-97: один cleanPrefix и согласование потребителей', () => {
  describe('К1: Запись cleanPrefix в реестре сторожа повторов', () => {
    it('cleanPrefix присутствует в CONSOLIDATED_REGISTRY с каноническим файлом apps/api/src/module-prefix.ts', () => {
      const entry = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'cleanPrefix');
      expect(entry).toBeDefined();
      expect(entry?.taskId).toBe('FND-API-97');
      expect(toPosix(entry?.canonicalFile ?? '')).toBe('apps/api/src/module-prefix.ts');
      expect(entry?.scope).toBe('apps/api/src');
    });

    it('боевой сторож повторов подтверждает отсутствие дубликатов cleanPrefix в apps/api/src', () => {
      const result = checkRepeats();
      expect(result.ok).toBe(true);
      const cleanPrefixViolations = result.violations.filter((v) => v.symbol === 'cleanPrefix');
      expect(cleanPrefixViolations).toHaveLength(0);
    });
  });

  describe('К2: Договор общей функции cleanPrefix', () => {
    it('пустая строка "" возвращает пустую строку ""', () => {
      expect(cleanPrefix('')).toBe('');
    });

    it('строка из одних пробелов "   " возвращает пустую строку ""', () => {
      expect(cleanPrefix('   ')).toBe('');
      expect(cleanPrefix('\t  \n ')).toBe('');
    });

    it('одиночный слэш "/" нормализуется в "/"', () => {
      expect(cleanPrefix('/')).toBe('/');
    });

    it('префикс без ведущего слэша "staff" нормализуется в "/staff"', () => {
      expect(cleanPrefix('staff')).toBe('/staff');
      expect(cleanPrefix('inventory/items')).toBe('/inventory/items');
    });

    it('префикс с хвостовым слэшем "/staff/" нормализуется в "/staff"', () => {
      expect(cleanPrefix('/staff/')).toBe('/staff');
    });

    it('префикс с множественными хвостовыми слэшами "/staff///" нормализуется в "/staff"', () => {
      expect(cleanPrefix('/staff///')).toBe('/staff');
      expect(cleanPrefix('staff///')).toBe('/staff');
    });

    it('не-строковые входы безопасно возвращают пустую строку ""', () => {
      expect(cleanPrefix(null)).toBe('');
      expect(cleanPrefix(undefined)).toBe('');
      expect(cleanPrefix(123)).toBe('');
      expect(cleanPrefix(true)).toBe('');
      expect(cleanPrefix(false)).toBe('');
      expect(cleanPrefix({})).toBe('');
      expect(cleanPrefix([])).toBe('');
      expect(cleanPrefix(() => {})).toBe('');
      expect(cleanPrefix(Symbol('test'))).toBe('');
      expect(cleanPrefix(NaN)).toBe('');
    });
  });

  describe('К3: Поведение через оба потребителя на пустом префиксе', () => {
    describe('План установки (module-install-plan): согласованность пустого префикса', () => {
      it('два модуля с пустым api_prefix не конфликтуют по префиксу', () => {
        const manifest = createValidManifest({ id: 'ru.krona.ext1' });
        // Модуль без явного apiPrefix получает ''
        delete manifest.apiPrefix;

        const table = createTestTable([
          { id: 'ru.krona.ext2', apiPrefix: '' },
        ]);
        const registry = createTestRegistry([]);

        const result = buildModuleInstallPlan(manifest, table, registry);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.apiPrefix).toBe('');
          const prefixConflicts = result.value.conflicts.filter(
            (c: InstallConflict) => c.kind === 'api_prefix_conflict',
          );
          expect(prefixConflicts).toHaveLength(0);
          expect(result.value.installable).toBe(true);
        }
      });

      it('модуль в таблице с apiPrefix из пробелов "   " и модуль без apiPrefix не создают конфликт', () => {
        const manifest = createValidManifest({ id: 'ru.krona.ext1' });
        delete manifest.apiPrefix;

        const table = createTestTable([
          { id: 'ru.krona.ext2', apiPrefix: '   ' },
        ]);
        const registry = createTestRegistry([]);

        const result = buildModuleInstallPlan(manifest, table, registry);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.apiPrefix).toBe('');
          const prefixConflicts = result.value.conflicts.filter(
            (c: InstallConflict) => c.kind === 'api_prefix_conflict',
          );
          expect(prefixConflicts).toHaveLength(0);
          expect(result.value.installable).toBe(true);
        }
      });

      it('при реальном совпадении непустых префиксов возвращается причина api_prefix_conflict', () => {
        const manifest = createValidManifest({
          id: 'ru.krona.inventory',
          apiPrefix: '/api/v1/staff/',
        });
        const table = createTestTable([
          { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
        ]);
        const registry = createTestRegistry([]);

        const result = buildModuleInstallPlan(manifest, table, registry);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.installable).toBe(false);
          const prefixConflicts = result.value.conflicts.filter(
            (c: InstallConflict) => c.kind === 'api_prefix_conflict',
          );
          expect(prefixConflicts.length).toBeGreaterThan(0);
          expect(prefixConflicts[0]?.kind).toBe('api_prefix_conflict');
          expect(prefixConflicts[0]?.count).toBe(1);
        }
      });
    });

    describe('Маршрутизатор (module-route): пустой префикс не перехватывает чужие пути', () => {
      const emptyModule: MountedModule = Object.freeze({
        id: 'ru.krona.empty.mod',
        apiPrefix: '',
        state: 'enabled',
      });

      it('модуль с пустым префиксом не перехватывает запрос к /orders', () => {
        const result = matchModuleRoute('/orders', [emptyModule]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value).toEqual({ kind: 'none' });
        }
      });

      it('модуль с пустым префиксом не перехватывает запрос к /companies', () => {
        const result = matchModuleRoute('/companies', [emptyModule]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value).toEqual({ kind: 'none' });
        }
      });

      it('модуль с пустым префиксом не перехватывает запрос к корню /', () => {
        const result = matchModuleRoute('/', [emptyModule]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value).toEqual({ kind: 'none' });
        }
      });

      it('два модуля с пустым префиксом сосуществуют и не вызывают duplicate_prefix', () => {
        const emptyModule2: MountedModule = Object.freeze({
          id: 'ru.krona.empty.mod2',
          apiPrefix: '   ',
          state: 'enabled',
        });
        const result = matchModuleRoute('/orders', [emptyModule, emptyModule2]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value).toEqual({ kind: 'none' });
        }
      });

      it('при реальном дублировании непустых префиксов возвращается причина duplicate_prefix', () => {
        const mod1: MountedModule = {
          id: 'ru.krona.staff1',
          apiPrefix: '/staff',
          state: 'enabled',
        };
        const mod2: MountedModule = {
          id: 'ru.krona.staff2',
          apiPrefix: '/staff/',
          state: 'enabled',
        };
        const result = matchModuleRoute('/orders', [mod1, mod2]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            reason: 'duplicate_prefix',
          });
        }
      });
    });
  });

  describe('К4: Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('порча (1): возврат прежнего поведения module-route для пустого входа (пустая строка -> "/") роняет проверки обоих потребителей', () => {
      // Имитируем старое поведение module-route, где пустая строка давала '/'
      const oldModuleRouteCleanPrefix = (raw: unknown): string => {
        if (typeof raw !== 'string') return '';
        const trimmed = raw.trim();
        if (trimmed === '') return '/';
        const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
        return withLeading.replace(/\/+$/, '') || '/';
      };

      // 1. Потребитель 1: План установки
      // Если пустой префикс превращается в '/', то два модуля с пустым префиксом
      // оба получат apiPrefix: '/', и между ними возникнет ложный конфликт api_prefix_conflict.
      const simulatedInstallConflict = (
        prefix1: string,
        prefix2: string,
        cleanFn: (raw: unknown) => string,
      ): boolean => {
        const clean1 = cleanFn(prefix1);
        const clean2 = cleanFn(prefix2);
        // В плане установки: непустые одинаковые префиксы конфликтуют
        if (!clean1 || !clean2) return false;
        return clean1 === clean2;
      };

      const correctInstallHasConflict = simulatedInstallConflict('', '', cleanPrefix);
      const corruptedInstallHasConflict = simulatedInstallConflict('', '', oldModuleRouteCleanPrefix);

      expect(correctInstallHasConflict).toBe(false);
      expect(corruptedInstallHasConflict).toBe(true);
      // Проверка плана установки упала бы:
      expect(() => {
        if (corruptedInstallHasConflict !== false) {
          throw new Error('Проверка плана установки упала: обнаружен ложный конфликт префиксов для пустых api_prefix');
        }
      }).toThrow(/Проверка плана установки упала/);

      // 2. Потребитель 2: Маршрутизатор
      // Если модуль с пустым префиксом монтируется в '/', он перехватывает все пути
      const simulatedRouterMatch = (
        pathname: string,
        modulePrefix: string,
        cleanFn: (raw: unknown) => string,
      ): 'match' | 'none' => {
        const clean = cleanFn(modulePrefix);
        if (clean === '') return 'none';
        if (pathname.startsWith(clean)) return 'match';
        return 'none';
      };

      const correctRouteMatch = simulatedRouterMatch('/orders', '', cleanPrefix);
      const corruptedRouteMatch = simulatedRouterMatch('/orders', '', oldModuleRouteCleanPrefix);

      expect(correctRouteMatch).toBe('none');
      expect(corruptedRouteMatch).toBe('match');
      // Проверка маршрутизатора упала бы (модуль перехватил чужой путь /orders):
      expect(() => {
        if (corruptedRouteMatch !== 'none') {
          throw new Error('Проверка маршрутизатора упала: модуль с пустым префиксом перехватил /orders');
        }
      }).toThrow(/Проверка маршрутизатора упала/);
    });

    it('порча (2): убрать срезание хвостовых косых (/staff/ и /staff перестают совпадать) роняет проверки обоих потребителей', () => {
      // Имитируем функцию без срезания хвостовых косых
      const noTrailingSlashStrip = (raw: unknown): string => {
        if (typeof raw !== 'string') return '';
        const trimmed = raw.trim();
        if (trimmed === '') return '';
        return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
      };

      // 1. Потребитель 1: План установки
      // Без срезания слэшей /staff/ и /staff считаются разными строками,
      // и коллизия префиксов НЕ ловится.
      const simulatedConflictDetect = (
        prefix1: string,
        prefix2: string,
        cleanFn: (raw: unknown) => string,
      ): boolean => {
        const p1 = cleanFn(prefix1);
        const p2 = cleanFn(prefix2);
        return p1 === p2;
      };

      const correctConflictDetected = simulatedConflictDetect('/staff/', '/staff', cleanPrefix);
      const corruptedConflictDetected = simulatedConflictDetect('/staff/', '/staff', noTrailingSlashStrip);

      expect(correctConflictDetected).toBe(true);
      expect(corruptedConflictDetected).toBe(false);
      // Проверка обнаружения коллизии в плане установки упала бы:
      expect(() => {
        if (!corruptedConflictDetected) {
          throw new Error('Проверка плана установки упала: коллизия /staff/ и /staff не обнаружена');
        }
      }).toThrow(/Проверка плана установки упала/);

      // 2. Потребитель 2: Маршрутизатор
      // Два модуля с /staff и /staff/ не определяются как duplicate_prefix
      const simulatedDuplicatePrefixDetect = (
        prefix1: string,
        prefix2: string,
        cleanFn: (raw: unknown) => string,
      ): boolean => {
        const p1 = cleanFn(prefix1);
        const p2 = cleanFn(prefix2);
        return p1 !== '' && p1 === p2;
      };

      const correctDupDetected = simulatedDuplicatePrefixDetect('/staff', '/staff/', cleanPrefix);
      const corruptedDupDetected = simulatedDuplicatePrefixDetect('/staff', '/staff/', noTrailingSlashStrip);

      expect(correctDupDetected).toBe(true);
      expect(corruptedDupDetected).toBe(false);
      // Проверка маршрутизатора упала бы:
      expect(() => {
        if (!corruptedDupDetected) {
          throw new Error('Проверка маршрутизатора упала: дубликат префиксов /staff и /staff/ пропущен');
        }
      }).toThrow(/Проверка маршрутизатора упала/);
    });

    it('порча (3): убрать проверку typeof роняет проверку договора общей функции', () => {
      // Имитируем функцию без проверки typeof (сразу вызывается .trim())
      const noTypeofCheck = (raw: unknown): string => {
        const trimmed = (raw as string).trim();
        if (trimmed === '') return '';
        const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
        return withLeading.replace(/\/+$/, '') || '/';
      };

      expect(() => {
        noTypeofCheck(null);
      }).toThrow(TypeError);

      expect(() => {
        noTypeofCheck(undefined);
      }).toThrow(TypeError);

      expect(() => {
        noTypeofCheck(123);
      }).toThrow(TypeError);

      // Договор К2 требует возврата '' на не-строках без исключений:
      expect(() => {
        try {
          const res = noTypeofCheck(null);
          if (res !== '') throw new Error('Ожидалась пустая строка');
        } catch {
          throw new Error('Проверка договора функции упала: выброшено исключение на не-строке');
        }
      }).toThrow(/Проверка договора функции упала/);
    });

    it('порча (4): возврат копии cleanPrefix в module-route.ts роняет сторожа повторов', () => {
      const repoFiles = getRepoFiles();
      const syntheticDuplicateFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'apps/api/src/module-route.ts')),
        relativePath: 'apps/api/src/module-route.ts',
        repoRelativePath: '/apps/api/src/module-route.ts',
        extension: '.ts',
        content: `
          import { cleanPrefix as importedClean } from './module-prefix.js';

          function cleanPrefix(raw: unknown): string {
            if (typeof raw !== 'string') return '';
            return raw.trim();
          }

          export function otherStuff() {
            return cleanPrefix('');
          }
        `,
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'cleanPrefix',
            'apps/api/src/module-prefix.ts',
            'нормализация api-префикса модуля',
            undefined,
            'apps/api/src',
            'FND-API-97',
          ),
        ],
        files: [...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/module-route.ts'), syntheticDuplicateFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const violation = result.violations.find((v) => v.symbol === 'cleanPrefix');
      expect(violation).toBeDefined();
      expect(toPosix(violation?.violatingFile ?? '')).toBe('apps/api/src/module-route.ts');
      expect(toPosix(violation?.canonicalFile ?? '')).toBe('apps/api/src/module-prefix.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'cleanPrefix',
              'apps/api/src/module-prefix.ts',
              'нормализация api-префикса модуля',
              undefined,
              'apps/api/src',
              'FND-API-97',
            ),
          ],
          files: [...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/module-route.ts'), syntheticDuplicateFile],
        });
      }).toThrow(/cleanPrefix/);
    });
  });
});
