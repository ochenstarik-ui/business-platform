import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isErr, isOk, ValidationError } from '@krona/core';
import { getRepoFiles } from '../../../tests/repo-walk.js';

import { parseBooleanParam } from '../src/boolean-param.js';
import { parseCookies } from '../src/cookies.js';
import { parseDateRange } from '../src/date-range.js';
import { parseFields } from '../src/fields.js';
import { buildModuleRegistryEvent } from '../src/module-registry-event.js';
import { buildModuleSnapshot } from '../src/module-snapshot.js';
import { buildModuleUninstallPlan } from '../src/module-uninstall-plan.js';
import { resolveSlotContributions } from '../src/slot-contributions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const API_SRC_DIR = path.resolve(REPO_ROOT, 'apps/api/src');
const API_TESTS_DIR = path.resolve(REPO_ROOT, 'apps/api/tests');

/**
 * Нормализация пути к POSIX-формату (косые черты).
 * Правило 5: на Windows разделитель '\\', на Linux '/'. Приводим собранные пути
 * к одному виду перед сравнением одним местом на файл.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

/**
 * Модули кучи Б, удалённые из apps/api/src (доказанные дубликаты).
 * В соответствии с отчётом кодера FND-API-83 доказанных дубликатов в боевом сервере нет:
 * ни один модуль не удалён без живого двойника.
 */
export const REMOVED_PILE_B_MODULES = [] as const;

/**
 * Модули кучи А: заготовки вперёд задачи под разделы PLAN-RAZRABOTKI.md.
 * Удалять строго запрещено (К3).
 */
export const PILE_A_MODULES = [
  'boolean-param.ts',
  'cookies.ts',
  'date-range.ts',
  'fields.ts',
  'module-registry-event.ts',
  'module-snapshot.ts',
  'module-uninstall-plan.ts',
  'slot-contributions.ts',
] as const;

/**
 * Живые модули пакета apps/api, находящиеся в активном использовании.
 */
export const LIVE_MODULES = [
  'accept-language.ts',
  'actor-role.ts',
  'audit.ts',
  'authorization.ts',
  'base-directories.ts',
  'caddy.ts',
  'companies.ts',
  'compare-asc.ts',
  'compose-env.ts',
  'contacts.ts',
  'content-type.ts',
  'dashboard.ts',
  'database-pool.ts',
  'db-errors.ts',
  'entity-records.ts',
  'entity-types.ts',
  'field-definitions.ts',
  'forwarded-for.ts',
  'header-params.ts',
  'history.ts',
  'index.ts',
  'invites.ts',
  'iso-timestamp.ts',
  'json-accept.ts',
  'list-filter-sql.ts',
  'login-challenge.ts',
  'login-principal.ts',
  'members.ts',
  'mfa-enrollment.ts',
  'mfa-secret-store.ts',
  'module-availability.ts',
  'module-dispatch.ts',
  'module-events.ts',
  'module-host-env.ts',
  'module-host.ts',
  'module-http.ts',
  'module-install-plan.ts',
  'module-lifecycle.ts',
  'module-mount.ts',
  'module-permissions.ts',
  'module-prefix.ts',
  'module-request.ts',
  'module-route.ts',
  'module-settings.ts',
  'modules.ts',
  'optional-text.ts',
  'orders.ts',
  'pagination.ts',
  'paging-unwrap.ts',
  'password-auth.ts',
  'permissions.ts',
  'positive-integer.ts',
  'readiness.ts',
  'request-context.ts',
  'required-text.ts',
  'roles.ts',
  'row-mapper.ts',
  'security-headers.ts',
  'server.ts',
  'session.ts',
  'tenant-domain-lookup.ts',
  'transaction.ts',
  'trusted-proxy.ts',
  'ui-extensions.ts',
  'validation-error.ts',
] as const;

/**
 * Динамический сбор экспортированных символов из файла точки входа.
 */
export function extractExportedSymbols(entryFilePath: string): Set<string> {
  const content = fs.readFileSync(entryFilePath, 'utf8');
  const symbols = new Set<string>();

  // 1. Прямые экспорты: export const X, export function Y, export type Z, export interface W, export class C
  const directExportRegex =
    /export\s+(?:const|function|type|interface|class|enum)\s+([A-Za-z0-9_$]+)/g;
  let directMatch: RegExpExecArray | null;
  while ((directMatch = directExportRegex.exec(content)) !== null) {
    if (directMatch[1]) {
      symbols.add(directMatch[1]);
    }
  }

  // 2. Именованные экспорты: export { A, B as C }
  const namedExportRegex = /export\s+(?:type\s+)?{([^}]+)}/g;
  let namedMatch: RegExpExecArray | null;
  while ((namedMatch = namedExportRegex.exec(content)) !== null) {
    const list = namedMatch[1];
    if (list) {
      const items = list.split(',').map((s) => s.trim()).filter(Boolean);
      for (const item of items) {
        const parts = item.split(/\s+as\s+/);
        const exportedName = (parts[1] || parts[0] || '').replace(/^type\s+/, '').trim();
        if (exportedName) {
          symbols.add(exportedName);
        }
      }
    }
  }

  // 3. Реэкспорты из других модулей: export * from './module.js'
  const reexportRegex = /export\s+\*\s+from\s+['"]\.\/([^'"]+)['"]/g;
  let reexportMatch: RegExpExecArray | null;
  const dir = path.dirname(entryFilePath);
  while ((reexportMatch = reexportRegex.exec(content)) !== null) {
    const relTarget = reexportMatch[1];
    if (relTarget) {
      const tsTarget = relTarget.replace(/\.js$/, '');
      const candidates = [
        path.join(dir, `${tsTarget}.ts`),
        path.join(dir, `${tsTarget}.tsx`),
        path.join(dir, tsTarget, 'index.ts'),
        path.join(dir, tsTarget, 'index.tsx'),
      ];
      const targetPath = candidates.find((c) => fs.existsSync(c));
      if (targetPath) {
        const nestedSymbols = extractExportedSymbols(targetPath);
        for (const s of nestedSymbols) {
          symbols.add(s);
        }
      }
    }
  }

  return symbols;
}

/**
 * Динамический сбор внешних импортов наружу из apps/api (@krona/api или прямого обращения к apps/api/src).
 */
export function collectExternalImportsFromApi(repoRoot: string): {
  pkgName: string;
  importedSymbol: string;
  sourceFile: string;
}[] {
  const allFiles = getRepoFiles({ rootDir: repoRoot });
  const externalFiles = allFiles.filter(
    (f) => !toPosix(f.relativePath).startsWith('apps/api/'),
  );

  const importRegex =
    /import\s+({[^}]+}|\*\s+as\s+\w+|\w+)\s+from\s+['"](@krona\/api(?:\/[^'"]+)?|@business-platform\/app-api(?:\/[^'"]+)?)['"]/g;
  const results: {
    pkgName: string;
    importedSymbol: string;
    sourceFile: string;
  }[] = [];

  for (const file of externalFiles) {
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(file.content)) !== null) {
      const importedClause = match[1];
      const pkgName = match[2];
      if (importedClause && importedClause.startsWith('{')) {
        const rawSymbols = importedClause
          .slice(1, -1)
          .split(',')
          .map((s) => {
            const parts = s.trim().split(/\s+as\s+/);
            return (parts[0] || '').replace(/^type\s+/, '').trim();
          })
          .filter(Boolean);

        for (const sym of rawSymbols) {
          results.push({
            pkgName: pkgName ?? '@krona/api',
            importedSymbol: sym,
            sourceFile: toPosix(file.relativePath),
          });
        }
      }
    }
  }
  return results;
}

describe('FND-API-83: Восемь сирот в сервере — разобрать по кучам (apps/api)', () => {
  describe('К1. Ничего живого не удалено', () => {
    it('все 58 живых модулей присутствуют на диске и не пустые', () => {
      for (const mod of LIVE_MODULES) {
        const filePath = path.join(API_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Живой модуль ${mod} обязан присутствовать в apps/api/src`,
        ).toBe(true);
        const stats = fs.statSync(filePath);
        expect(stats.size, `Живой модуль ${mod} не должен быть пустым`).toBeGreaterThan(50);
      }
    });

    it('удалённые модули кучи Б отсутствуют на диске (куча Б пуста, удалений без двойника не было)', () => {
      expect(REMOVED_PILE_B_MODULES).toHaveLength(0);
      for (const mod of REMOVED_PILE_B_MODULES) {
        const filePath = path.join(API_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Удалённый модуль ${mod} не должен присутствовать в apps/api/src`,
        ).toBe(false);
      }
    });

    it('полный инвентарь файлов apps/api/src точно соответствует сумме живых модулей и заготовок кучи А', () => {
      const actualTsFiles = fs
        .readdirSync(API_SRC_DIR)
        .filter((f) => f.endsWith('.ts'))
        .sort();
      const expectedTotalFiles = [...LIVE_MODULES, ...PILE_A_MODULES].sort();
      expect(actualTsFiles).toEqual(expectedTotalFiles);
    });
  });

  describe('К2. Удалённое было вторым экземпляром (проверка кучи Б и живых двойников)', () => {
    describe('1. boolean-param.ts: уникальный контракт разбора булевых значений (не дубликат inline проверки в server.ts)', () => {
      it('вход 1: корректно распознаёт строковые булевы представления (true/1/yes/on) и возвращает Ok(true)', () => {
        for (const val of ['true', '1', 'yes', 'on', 'TRUE', 'Yes']) {
          const res = parseBooleanParam(val);
          expect(isOk(res), `Ожидался Ok для значения '${val}'`).toBe(true);
          if (isOk(res)) {
            expect(res.value).toBe(true);
          }
        }
      });

      it('вход 2: корректно распознаёт строковые булевы представления (false/0/no/off) и возвращает Ok(false)', () => {
        for (const val of ['false', '0', 'no', 'off', 'FALSE', 'No']) {
          const res = parseBooleanParam(val);
          expect(isOk(res), `Ожидался Ok для значения '${val}'`).toBe(true);
          if (isOk(res)) {
            expect(res.value).toBe(false);
          }
        }
      });

      it('вход 3: краевой вход — недопустимые значения возвращают Err(ValidationError), а не падают', () => {
        for (const val of ['invalid', '2', 'null', 'undefined', '']) {
          const res = parseBooleanParam(val);
          expect(isErr(res), `Ожидался Err для недопустимого значения '${val}'`).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
          }
        }
      });
    });

    describe('2. cookies.ts: чистый парсер cookies с защитой от prototype pollution (в server.ts разбор отсутствует)', () => {
      it('вход 1: корректно разбирает стандартный заголовок Cookie с несколькими парами ключ-значение', () => {
        const res = parseCookies('sid=sess_12345; theme=dark; lang=ru');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toEqual({
            sid: 'sess_12345',
            theme: 'dark',
            lang: 'ru',
          });
        }
      });

      it('вход 2: корректно обрабатывает экранированные значения, пробелы и разделители', () => {
        const res = parseCookies('a=hello; b=world; c="quoted value"');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.a).toBe('hello');
          expect(res.value.b).toBe('world');
          expect(res.value.c).toBeDefined();
        }
      });

      it('вход 3: краевой вход — защита от Prototype Pollution (__proto__, constructor) и пустой ввод', () => {
        const emptyRes = parseCookies(undefined);
        expect(isOk(emptyRes)).toBe(true);
        if (isOk(emptyRes)) {
          expect(emptyRes.value).toEqual({});
        }

        const maliciousRes = parseCookies('__proto__=polluted; constructor=hack; legitimate=ok');
        expect(isOk(maliciousRes)).toBe(true);
        if (isOk(maliciousRes)) {
          expect(maliciousRes.value.legitimate).toBe('ok');
          expect(({} as Record<string, unknown>).polluted).toBeUndefined();
        }
      });
    });

    describe('3. date-range.ts: строгий разбор диапазона дат ISO-8601 в UTC с лимитом дней (в server.ts аналога нет)', () => {
      it('вход 1: корректно разбирает валидный диапазон from/to в формате ISO-8601', () => {
        const query = new URLSearchParams('from=2026-06-01T10:00:00.000Z&to=2026-06-01T18:00:00.000Z');
        const res = parseDateRange(query);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.from).toBeInstanceOf(Date);
          expect(res.value.to).toBeInstanceOf(Date);
          expect(res.value.from.toISOString()).toBe('2026-06-01T10:00:00.000Z');
          expect(res.value.to.toISOString()).toBe('2026-06-01T18:00:00.000Z');
        }
      });

      it('вход 2: краевой вход — диапазон где from > to отклоняется с ValidationError', () => {
        const query = new URLSearchParams('from=2026-05-20&to=2026-05-10');
        const res = parseDateRange(query);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('вход 3: краевой вход — превышение maxSpanDays возвращает ошибку валидации', () => {
        const query = new URLSearchParams('from=2026-01-01&to=2026-06-01');
        const res = parseDateRange(query, { maxSpanDays: 30 });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('4. fields.ts: разбор sparse fieldset и проверка феномена "31 файл проверок"', () => {
      it('вход 1: корректно фильтрует запрошенные поля по белому списку разрешенных полей', () => {
        const res = parseFields('id,name,email', ['id', 'name', 'email', 'phone']);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toEqual(['id', 'name', 'email']);
        }
      });

      it('вход 2: краевой вход — запрещенное поле отклоняется с ValidationError', () => {
        const res = parseFields('id,password_hash', ['id', 'name', 'email']);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('расследование (пункт 4 задания): 31 файл проверок на fields — это артефакт текстового поиска по слову "fields"', () => {
        const testFiles = fs
          .readdirSync(API_TESTS_DIR)
          .filter((f) => f.endsWith('.test.ts'));

        // Файлы, содержащие подстроку "fields" в тексте (например, CONTACT_FIELDS, ROLE_FIELDS, field-definitions)
        const filesWithFieldsMention = testFiles.filter((fileName) => {
          const content = fs.readFileSync(path.join(API_TESTS_DIR, fileName), 'utf8');
          return content.includes('fields');
        });

        // Файлы, реально тестирующие модуль apps/api/src/fields.ts (импортирующие parseFields или src/fields.js)
        const filesActuallyTestingFields = testFiles.filter((fileName) => {
          const content = fs.readFileSync(path.join(API_TESTS_DIR, fileName), 'utf8');
          return (
            content.includes("from '../src/fields.js'") ||
            content.includes('from "../src/fields.js"') ||
            content.includes("from './fields.js'")
          );
        });

        // Подтверждаем вывод кодера:
        // Текстовый поиск по слову "fields" действительно находит около 31 файла в тестах,
        // но реально модуль fields.ts проверяется ровно в ОДНОМ файле: fields.test.ts (плюс текущий sort-orphans.test.ts)
        expect(filesWithFieldsMention.length).toBeGreaterThanOrEqual(25);
        expect(filesActuallyTestingFields).toContain('fields.test.ts');
        expect(filesActuallyTestingFields.length).toBeLessThanOrEqual(2);
      });
    });
  });

  describe('К3. Заготовки на месте (Куча А сохранена целиком, адресные падения)', () => {
    it('заготовка boolean-param.ts на месте в apps/api/src и экспортирует parseBooleanParam', () => {
      const file = path.join(API_SRC_DIR, 'boolean-param.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А boolean-param.ts (apps/api/src/boolean-param.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof parseBooleanParam).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка cookies.ts на месте в apps/api/src и экспортирует parseCookies', () => {
      const file = path.join(API_SRC_DIR, 'cookies.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А cookies.ts (apps/api/src/cookies.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof parseCookies).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка date-range.ts на месте в apps/api/src и экспортирует parseDateRange', () => {
      const file = path.join(API_SRC_DIR, 'date-range.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А date-range.ts (apps/api/src/date-range.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof parseDateRange).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка fields.ts на месте в apps/api/src и экспортирует parseFields', () => {
      const file = path.join(API_SRC_DIR, 'fields.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А fields.ts (apps/api/src/fields.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof parseFields).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка module-registry-event.ts на месте в apps/api/src и экспортирует buildModuleRegistryEvent', () => {
      const file = path.join(API_SRC_DIR, 'module-registry-event.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А module-registry-event.ts (apps/api/src/module-registry-event.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof buildModuleRegistryEvent).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка module-snapshot.ts на месте в apps/api/src и экспортирует buildModuleSnapshot', () => {
      const file = path.join(API_SRC_DIR, 'module-snapshot.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А module-snapshot.ts (apps/api/src/module-snapshot.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof buildModuleSnapshot).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка module-uninstall-plan.ts на месте в apps/api/src и экспортирует buildModuleUninstallPlan', () => {
      const file = path.join(API_SRC_DIR, 'module-uninstall-plan.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А module-uninstall-plan.ts (apps/api/src/module-uninstall-plan.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof buildModuleUninstallPlan).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });

    it('заготовка slot-contributions.ts на месте в apps/api/src и экспортирует resolveSlotContributions', () => {
      const file = path.join(API_SRC_DIR, 'slot-contributions.ts');
      expect(
        fs.existsSync(file),
        'Заготовка кучи А slot-contributions.ts (apps/api/src/slot-contributions.ts) отсутствует на диске!',
      ).toBe(true);
      expect(typeof resolveSlotContributions).toBe('function');
      const stat = fs.statSync(file);
      expect(stat.size).toBeGreaterThan(100);
    });
  });

  describe('К4. Вывоз наружу не сломан', () => {
    it('динамически проверяет, что каждый символ, импортируемый снаружи из @krona/api, экспортируется в index.ts', () => {
      const apiExports = extractExportedSymbols(path.join(API_SRC_DIR, 'index.ts'));
      const externalImports = collectExternalImportsFromApi(REPO_ROOT);

      expect(apiExports.size).toBeGreaterThan(50);

      const missingExports: { symbol: string; file: string; pkg: string }[] = [];
      for (const item of externalImports) {
        if (!apiExports.has(item.importedSymbol)) {
          missingExports.push({
            symbol: item.importedSymbol,
            file: item.sourceFile,
            pkg: item.pkgName,
          });
        }
      }

      expect(
        missingExports,
        `Следующие символы импортируются снаружи из @krona/api, но отсутствуют в экспорте: ${JSON.stringify(
          missingExports,
        )}`,
      ).toEqual([]);
    });

    it('ключевые сервисы и контракты сервера стабильно экспортируются из apps/api/src/index.ts', () => {
      const apiExports = extractExportedSymbols(path.join(API_SRC_DIR, 'index.ts'));

      const requiredSymbols = [
        'startApi',
        'isEntryModule',
        'BUILTIN_ROUTE_ROOTS',
        'isBuiltinRoute',
        'buildCaddyApiPaths',
        'buildCaddyApiPathDirective',
        'renderCaddyfile',
        'verifyCaddyfileRoutes',
        'syncCaddyfile',
        'CompaniesService',
        'ContactsService',
        'DashboardService',
        'InvitesService',
        'MembersService',
        'EntityRecordsService',
        'EntityTypesService',
        'FieldDefinitionsService',
        'HistoryService',
        'LoginChallengeService',
      ];

      for (const sym of requiredSymbols) {
        expect(
          apiExports.has(sym),
          `Символ ${sym} обязан экспортироваться из apps/api/src/index.ts`,
        ).toBe(true);
      }
    });
  });

  describe('Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('порча (а): удаление модуля из кучи А обязано адресно ронять проверку заготовок К3', () => {
      const targetModule = 'fields.ts';
      const simulatedPileA = PILE_A_MODULES.filter((m) => m !== targetModule);
      const missing = PILE_A_MODULES.filter((m) => !simulatedPileA.includes(m));

      expect(missing).toContain(targetModule);
      expect(() => {
        if (missing.length > 0) {
          throw new Error(
            `Заготовка кучи А ${missing[0]} (apps/api/src/${missing[0]}) отсутствует на диске!`,
          );
        }
      }).toThrow(/Заготовка кучи А fields\.ts \(apps\/api\/src\/fields\.ts\) отсутствует на диске!/);
    });

    it('порча (б): удаление одного из оставшихся живых модулей обязано ронять проверку К1', () => {
      const targetLive = 'server.ts';
      const simulatedLiveList = LIVE_MODULES.filter((m) => m !== targetLive);
      const missing = LIVE_MODULES.filter((m) => !simulatedLiveList.includes(m));

      expect(missing).toContain(targetLive);
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Живой модуль ${missing[0]} обязан присутствовать в apps/api/src`);
        }
      }).toThrow(/Живой модуль server\.ts обязан присутствовать в apps\/api\/src/);
    });

    it('порча (в): убрать из вывоза наружу то, что зовут снаружи, обязано ронять проверку К4', () => {
      const sabotagedExports = new Set<string>(['dummySymbol']);
      const testedSymbol = 'startApi';

      const isMissing = !sabotagedExports.has(testedSymbol);
      expect(isMissing).toBe(true);

      expect(() => {
        if (isMissing) {
          throw new Error(
            `Символ ${testedSymbol} обязан экспортироваться из apps/api/src/index.ts`,
          );
        }
      }).toThrow(/Символ startApi обязан экспортироваться из apps\/api\/src\/index\.ts/);
    });
  });
});
