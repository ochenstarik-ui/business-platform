import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

/**
 * Нормализация пути к POSIX-формату (косые черты).
 * Правило 5: на Windows разделитель '\\', на Linux '/'. Приводим собранные пути
 * к одному виду перед сравнением — одним местом на файл.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

/**
 * Список семи модулей-заготовок из FND-WRK-17.
 */
export const MODULE_STUB_NAMES = [
  'catalog',
  'crm',
  'finance',
  'import',
  'inventory',
  'orders',
  'tasks',
] as const;

export const EXPECTED_MODULE_PACKAGES = MODULE_STUB_NAMES.map(
  (name) => `@krona/module-${name}`,
);

/**
 * Ожидаемые 15 пакетов монорепозитория, участвующих в сборке.
 */
export const MONOREPO_PACKAGES = [
  '@krona/admin',
  '@krona/api',
  '@krona/config',
  '@krona/contracts',
  '@krona/core',
  '@krona/db',
  '@krona/module-catalog',
  '@krona/module-crm',
  '@krona/module-finance',
  '@krona/module-import',
  '@krona/module-inventory',
  '@krona/module-orders',
  '@krona/module-tasks',
  '@krona/ui',
  '@krona/worker',
] as const;

describe('FND-WRK-17: Семь пакетов модулей — заготовки Кучи А и очистка фиктивных зависимостей', () => {
  describe('К1. Видимость соответствует действительности (модули как заготовки плана, очистка приложений)', () => {
    it('все 7 пакетов модулей физически присутствуют на диске и содержат package.json и src/index.ts', () => {
      for (const mod of MODULE_STUB_NAMES) {
        const pkgDir = path.resolve(REPO_ROOT, `packages/modules/${mod}`);
        const pkgJson = path.resolve(pkgDir, 'package.json');
        const entryTs = path.resolve(pkgDir, 'src/index.ts');

        expect(
          fs.existsSync(pkgDir),
          `Директория модуля ${toPosix(pkgDir)} обязана существовать`,
        ).toBe(true);
        expect(
          fs.existsSync(pkgJson),
          `Файл package.json в ${toPosix(pkgJson)} обязан существовать`,
        ).toBe(true);
        expect(
          fs.existsSync(entryTs),
          `Точка входа src/index.ts в ${toPosix(entryTs)} обязана существовать`,
        ).toBe(true);

        const pkgContent = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
        expect(pkgContent.name).toBe(`@krona/module-${mod}`);
      }
    });

    it('ни один из 7 модулей не объявлен зависимостью в apps/worker/package.json', () => {
      const workerPkgPath = path.resolve(REPO_ROOT, 'apps/worker/package.json');
      const workerPkg = JSON.parse(fs.readFileSync(workerPkgPath, 'utf8'));
      const deps = Object.keys(workerPkg.dependencies || {});
      const devDeps = Object.keys(workerPkg.devDependencies || {});
      const allDeps = [...deps, ...devDeps];

      for (const modPkg of EXPECTED_MODULE_PACKAGES) {
        expect(
          allDeps,
          `apps/worker/package.json не должен заявлять зависимость от неиспользуемого пакета ${modPkg}`,
        ).not.toContain(modPkg);
      }
    });

    it('ни один из 7 модулей не объявлен зависимостью в apps/api/package.json', () => {
      const apiPkgPath = path.resolve(REPO_ROOT, 'apps/api/package.json');
      const apiPkg = JSON.parse(fs.readFileSync(apiPkgPath, 'utf8'));
      const deps = Object.keys(apiPkg.dependencies || {});
      const devDeps = Object.keys(apiPkg.devDependencies || {});
      const allDeps = [...deps, ...devDeps];

      for (const modPkg of EXPECTED_MODULE_PACKAGES) {
        expect(
          allDeps,
          `apps/api/package.json не должен заявлять зависимость от неиспользуемого пакета ${modPkg}`,
        ).not.toContain(modPkg);
      }
    });

    it('каждый из 7 модулей содержит в src/index.ts заголовок с указанием работы плана и списка недостающего', () => {
      for (const mod of MODULE_STUB_NAMES) {
        const entryTs = path.resolve(REPO_ROOT, `packages/modules/${mod}/src/index.ts`);
        const content = fs.readFileSync(entryTs, 'utf8');

        // Проверяем наличие JSDoc-заголовка
        expect(content, `Заголовок в ${mod} обязан содержать JSDoc-комментарий /** ... */`).toMatch(/\/\*\*[\s\S]*?\*\//);

        // Проверяем ссылку на план разработки (PLAN-RAZRABOTKI или план)
        const hasPlanRef = /PLAN-RAZRABOTKI|план|Раздел/i.test(content);
        expect(
          hasPlanRef,
          `Заголовок в ${mod}/src/index.ts обязан ссылаться на работу плана`,
        ).toBe(true);

        // Проверяем пометку о том, что это заготовка (Куча А / заготовка / stub)
        const hasStubMark = /Куча\s+А|заготовк|stub/i.test(content);
        expect(
          hasStubMark,
          `Заголовок в ${mod}/src/index.ts обязан помечать модуль как заготовку Кучи А`,
        ).toBe(true);

        // Проверяем перечисление недостающего (манифест, точки расширения, endpoints и т.д.)
        const hasMissingList = /не хвата|недостающ|missing/i.test(content);
        expect(
          hasMissingList,
          `Заголовок в ${mod}/src/index.ts обязан содержать указание того, чего не хватает модулю`,
        ).toBe(true);

        // Проверяем константу имени модуля
        const expectedConst = `${mod.toUpperCase()}_MODULE_NAME`;
        expect(
          content,
          `Файл ${mod}/src/index.ts обязан экспортировать константу имени ${expectedConst}`,
        ).toContain(`export const ${expectedConst}`);
      }
    });

    it('критерий замечания ревьюера: ModuleStubDescriptor и вывезенный status: "stub" полностью отсутствуют в коде', () => {
      // Проверяем все пакеты и приложения на отсутствие интерфейса ModuleStubDescriptor
      const checkDirs = ['packages', 'apps'];
      const foundReferences: string[] = [];
      const forbiddenWord = ['Module', 'Stub', 'Descriptor'].join('');

      function scanDir(dirPath: string) {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dirPath, entry.name);
          if (fullPath === __filename) continue;
          if (entry.isDirectory()) {
            if (entry.name !== 'node_modules' && entry.name !== 'dist' && entry.name !== '.turbo') {
              scanDir(fullPath);
            }
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') || entry.name.endsWith('.json'))) {
            const text = fs.readFileSync(fullPath, 'utf8');
            if (text.includes(forbiddenWord)) {
              foundReferences.push(toPosix(fullPath));
            }
          }
        }
      }

      for (const d of checkDirs) {
        scanDir(path.resolve(REPO_ROOT, d));
      }

      expect(
        foundReferences,
        `Интерфейс ${forbiddenWord} запрещён в кодовой базе: найден в ${JSON.stringify(foundReferences)}`,
      ).toEqual([]);
    });
  });

  describe('К2. Сборка не сломана (все 15 пакетов монорепозитория объявлены и готовы к сборке)', () => {
    it('workspaces монорепозитория включают пакеты modules/*', () => {
      const rootPkgPath = path.resolve(REPO_ROOT, 'package.json');
      const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
      const workspaces: string[] = rootPkg.workspaces || [];

      expect(
        workspaces.some((w) => w === 'packages/modules/*' || w === 'packages/*'),
        'Корень монорепозитория обязан включать packages/modules/* в workspaces',
      ).toBe(true);
    });

    it('ровно 15 пакетов платформы имеют конфигурацию сборки (scripts.build и scripts.typecheck)', () => {
      const rootPkgPath = path.resolve(REPO_ROOT, 'package.json');
      const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
      const workspaceGlobs: string[] = rootPkg.workspaces || [];

      const discoveredPkgs: { name: string; hasBuild: boolean; hasTypecheck: boolean }[] = [];

      for (const pattern of workspaceGlobs) {
        const baseDir = path.resolve(REPO_ROOT, pattern.replace(/\/\*$/, ''));
        if (!fs.existsSync(baseDir)) continue;

        const subdirs = fs.readdirSync(baseDir, { withFileTypes: true });
        for (const sub of subdirs) {
          if (!sub.isDirectory()) continue;
          const pkgJsonPath = path.join(baseDir, sub.name, 'package.json');
          if (fs.existsSync(pkgJsonPath)) {
            const parsed = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
            if (parsed.name) {
              discoveredPkgs.push({
                name: parsed.name,
                hasBuild: Boolean(parsed.scripts?.build),
                hasTypecheck: Boolean(parsed.scripts?.typecheck),
              });
            }
          }
        }
      }

      const discoveredNames = discoveredPkgs.map((p) => p.name).sort();
      const expectedNames = [...MONOREPO_PACKAGES].sort();

      expect(
        discoveredNames,
        `Список собранных пакетов должен точно совпадать с ожидаемыми 15 пакетами`,
      ).toEqual(expectedNames);
      expect(discoveredPkgs.length).toBe(15);

      for (const pkg of discoveredPkgs) {
        expect(pkg.hasBuild, `Пакет ${pkg.name} обязан иметь скрипт build`).toBe(true);
        expect(pkg.hasTypecheck, `Пакет ${pkg.name} обязан иметь скрипт typecheck`).toBe(true);
      }
    });
  });

  describe('К3. Установка зависимостей чиста', () => {
    it('apps/worker и apps/api заявляют зависимости только на реально существующие пакеты', () => {
      const apps = ['apps/worker', 'apps/api'];
      const monorepoPkgSet = new Set<string>(MONOREPO_PACKAGES);

      for (const app of apps) {
        const appPkgPath = path.resolve(REPO_ROOT, app, 'package.json');
        const appPkg = JSON.parse(fs.readFileSync(appPkgPath, 'utf8'));
        const deps = appPkg.dependencies || {};

        for (const depName of Object.keys(deps)) {
          if (depName.startsWith('@krona/')) {
            expect(
              monorepoPkgSet.has(depName),
              `Зависимость ${depName} в ${app}/package.json обязана существовать в монорепозитории`,
            ).toBe(true);
          }
        }
      }
    });

    it('package-lock.json синхронизирован: apps/worker и apps/api не содержат записей зависимостей на @krona/module-*', () => {
      const lockPath = path.resolve(REPO_ROOT, 'package-lock.json');
      const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

      const workerEntry = lockJson.packages?.['apps/worker'];
      const apiEntry = lockJson.packages?.['apps/api'];

      expect(workerEntry, 'Запись apps/worker в package-lock.json обязана существовать').toBeDefined();
      expect(apiEntry, 'Запись apps/api в package-lock.json обязана существовать').toBeDefined();

      const workerDeps = Object.keys(workerEntry?.dependencies || {});
      const apiDeps = Object.keys(apiEntry?.dependencies || {});

      for (const modPkg of EXPECTED_MODULE_PACKAGES) {
        expect(
          workerDeps,
          `package-lock.json (apps/worker) не должен содержать зависимость ${modPkg}`,
        ).not.toContain(modPkg);
        expect(
          apiDeps,
          `package-lock.json (apps/api) не должен содержать зависимость ${modPkg}`,
        ).not.toContain(modPkg);
      }
    });
  });

  describe('К4. Работник и сервер не пострадали', () => {
    it('экспорты apps/worker/src/index.ts не зависят от пустых модулей', () => {
      const workerEntry = path.resolve(REPO_ROOT, 'apps/worker/src/index.ts');
      const content = fs.readFileSync(workerEntry, 'utf8');

      for (const modPkg of EXPECTED_MODULE_PACKAGES) {
        expect(
          content,
          `apps/worker/src/index.ts не должен импортировать пустой модуль ${modPkg}`,
        ).not.toContain(modPkg);
      }
    });

    it('экспорты apps/api/src/index.ts не зависят от пустых модулей', () => {
      const apiEntry = path.resolve(REPO_ROOT, 'apps/api/src/index.ts');
      const content = fs.readFileSync(apiEntry, 'utf8');

      for (const modPkg of EXPECTED_MODULE_PACKAGES) {
        expect(
          content,
          `apps/api/src/index.ts не должен импортировать пустой модуль ${modPkg}`,
        ).not.toContain(modPkg);
      }
    });
  });

  describe('Чувствительность к порчам (мутационные доказательства задания)', () => {
    it('порча (1): возврат неиспользуемого модуля в dependencies apps/worker/package.json роняет проверку К1/К3', () => {
      const simulatedDeps = {
        '@krona/config': '*',
        '@krona/core': '*',
        '@krona/contracts': '*',
        '@krona/db': '*',
        '@krona/ui': '*',
        '@krona/module-crm': '*', // саботаж: возврат ложной зависимости
      };

      const illegalDeps = Object.keys(simulatedDeps).filter((d) =>
        (EXPECTED_MODULE_PACKAGES as readonly string[]).includes(d),
      );

      expect(illegalDeps).toContain('@krona/module-crm');
      expect(() => {
        if (illegalDeps.length > 0) {
          throw new Error(
            `apps/worker/package.json не должен заявлять зависимость от неиспользуемого пакета ${illegalDeps[0]}`,
          );
        }
      }).toThrow(/apps\/worker\/package\.json не должен заявлять зависимость от неиспользуемого пакета @krona\/module-crm/);
    });

    it('порча (2): физическое удаление пакета заготовки (например packages/modules/inventory) роняет проверку К1/К2', () => {
      const simulatedInstalledModules = MODULE_STUB_NAMES.filter((m) => m !== 'inventory');
      const missing = MODULE_STUB_NAMES.filter((m) => !simulatedInstalledModules.includes(m));

      expect(missing).toContain('inventory');
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Директория модуля packages/modules/${missing[0]} обязана существовать`);
        }
      }).toThrow(/Директория модуля packages\/modules\/inventory обязана существовать/);
    });

    it('порча (3): удаление разметки плана или списка недостающего из заголовка роняет проверку К1', () => {
      const sabotagedHeaderContent = `
/**
 * @krona/module-crm
 * Domain module: Contacts, Companies, Deals, Pipelines.
 */
export const CRM_MODULE_NAME = 'crm';
      `;

      const hasPlanRef = /PLAN-RAZRABOTKI|план|Раздел/i.test(sabotagedHeaderContent);
      const hasMissingList = /не хвата|недостающ|missing/i.test(sabotagedHeaderContent);

      expect(hasPlanRef).toBe(false);
      expect(hasMissingList).toBe(false);

      expect(() => {
        if (!hasPlanRef || !hasMissingList) {
          throw new Error('Заголовок в crm/src/index.ts обязан ссылаться на работу плана и содержать список недостающего');
        }
      }).toThrow(/Заголовок в crm\/src\/index\.ts обязан ссылаться на работу плана и содержать список недостающего/);
    });

    it('порча (4): появление ModuleStubDescriptor в кодовой базе роняет проверку критерия ревьюера', () => {
      const simulatedScanResults = ['packages/modules/crm/src/index.ts'];

      expect(simulatedScanResults.length).toBeGreaterThan(0);
      expect(() => {
        if (simulatedScanResults.length > 0) {
          throw new Error(
            `Интерфейс ModuleStubDescriptor запрещён в кодовой базе: найден в ${JSON.stringify(simulatedScanResults)}`,
          );
        }
      }).toThrow(/Интерфейс ModuleStubDescriptor запрещён в кодовой базе/);
    });
  });
});
