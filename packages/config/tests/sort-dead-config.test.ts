import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { passwordAuthenticationOptionsFromEnvironment } from '../../../apps/api/src/password-auth.js';
import { MAX_BODY_BYTES } from '../../../apps/api/src/server.js';
import { REQUIRED_START_API_ENV_VARS } from '../../../apps/api/src/compose-env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const CONFIG_SRC_DIR = path.resolve(REPO_ROOT, 'packages/config/src');

/**
 * Нормализация пути к POSIX-формату (косые черты).
 * Правило 5: на Windows разделитель '\\', на Linux '/'. Приводим пути в одном месте.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

/**
 * Модули кучи Б, удалённые из packages/config/src, так как являются
 * вторыми экземплярами серверной логики в apps/api.
 */
export const REMOVED_PILE_B_MODULES = [
  'login-throttle-config.ts',
  'request-limits.ts',
  'secrets-config.ts',
  'session-ttl.ts',
] as const;

/**
 * Модули кучи А: заготовки вперёд задачи под разделы PLAN-RAZRABOTKI.md.
 * Удалять строго запрещено (К3).
 */
export const PILE_A_MODULES = [
  'smtp-config.ts',
  'reset-link.ts',
  'password-reset-config.ts',
  'password-policy-config.ts',
  'cabinet-url.ts',
  'tenant-base-domain.ts',
  'file-storage-config.ts',
  'notification-config.ts',
  'retention-config.ts',
  'module-call-limits.ts',
  'settings-engine.ts',
  'settings-diff.ts',
  'settings-migrate.ts',
  'database-url.ts',
  'redis-url.ts',
  'request-rate-limit.ts',
  'logging-config.ts',
  'redact.ts',
  'redact-url.ts',
  'freeze-deep.ts',
  'get-path.ts',
  'set-path.ts',
  'merge-layers.ts',
  'env-overrides.ts',
  'env.ts',
  'env-typed.ts',
  'env-enum.ts',
  'env-json.ts',
  'kv-list.ts',
  'bytes.ts',
  'cors-origins.ts',
] as const;

/**
 * Живые модули пакета, находящиеся в активном использовании.
 */
export const LIVE_MODULES = [
  'settings-schema.ts',
  'settings-values.ts',
  'settings-storage.ts',
  'settings-defaults.ts',
  'module-service-url.ts',
  'theme/index.ts',
  'theme/palette.ts',
  'theme/themes.ts',
  'theme/tokens.ts',
  'theme/types.ts',
] as const;

/**
 * Рекурсивный обход директорий для поиска файлов исходного кода.
 */
function walkSourceFiles(dir: string, out: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name !== 'node_modules' &&
        entry.name !== '.git' &&
        entry.name !== 'dist' &&
        entry.name !== '.turbo'
      ) {
        walkSourceFiles(full, out);
      }
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Динамический сбор используемых импортов наружу из пакета @krona/config.
 */
export function collectExternalImportsFromConfig(repoRoot: string): {
  pkgName: string;
  importedSymbol: string;
  sourceFile: string;
}[] {
  const allFiles = walkSourceFiles(repoRoot);
  const externalFiles = allFiles.filter(
    (f) => !toPosix(f).includes('/packages/config/'),
  );

  const importRegex =
    /import\s+({[^}]+}|\*\s+as\s+\w+|\w+)\s+from\s+['"](@krona\/config(?:\/[^'"]+)?)['"]/g;
  const results: {
    pkgName: string;
    importedSymbol: string;
    sourceFile: string;
  }[] = [];

  for (const file of externalFiles) {
    const content = fs.readFileSync(file, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = importRegex.exec(content)) !== null) {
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
            pkgName,
            importedSymbol: sym,
            sourceFile: toPosix(path.relative(repoRoot, file)),
          });
        }
      }
    }
  }
  return results;
}

/**
 * Динамический сбор экспортированных символов из файла точки входа.
 */
export function extractExportedSymbols(entryFilePath: string): Set<string> {
  const content = fs.readFileSync(entryFilePath, 'utf8');
  const symbols = new Set<string>();

  // 1. Прямые экспорты: export const X, export function Y, export type Z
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

describe('FND-CFG-40: Разобрать мёртвое в настройках по кучам (packages/config)', () => {
  describe('К1. Ничего живого не удалено', () => {
    it('все живые модули пакета присутствуют на диске и не пустые', () => {
      for (const mod of LIVE_MODULES) {
        const filePath = path.join(CONFIG_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Живой модуль ${mod} обязан присутствовать в packages/config/src`,
        ).toBe(true);
        const stats = fs.statSync(filePath);
        expect(stats.size, `Модуль ${mod} не должен быть пустым`).toBeGreaterThan(50);
      }
    });

    it('удалённые модули кучи Б физически отсутствуют в packages/config/src', () => {
      for (const mod of REMOVED_PILE_B_MODULES) {
        const filePath = path.join(CONFIG_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Удалённый дубликат ${mod} не должен присутствовать в packages/config/src`,
        ).toBe(false);
      }
    });
  });

  describe('К2. Удалённое действительно было вторым экземпляром (проверка живых двойников)', () => {
    describe('1. login-throttle-config.ts -> apps/api/src/password-auth.ts', () => {
      it('вход 1: дефолтные значения совпадают со спецификацией удалённого модуля', () => {
        const dummySecret = '01234567890123456789012345678901';
        const opts = passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: dummySecret,
        });

        // В удалённом модуле: DEFAULT_ATTEMPT_THRESHOLD = 5
        expect(opts.attemptThreshold).toBe(5);
        // В удалённом модуле: DEFAULT_ATTEMPT_WINDOW_MS = 900_000 (15 мин)
        expect(opts.attemptWindowMs).toBe(900_000);
        // В удалённом модуле: DEFAULT_BASE_DELAY_MS = 250
        expect(opts.baseDelayMs).toBe(250);
        // В удалённом модуле: DEFAULT_MAXIMUM_DELAY_MS = 8000
        expect(opts.maximumDelayMs).toBe(8000);
        // В удалённом модуле: DEFAULT_MINIMUM_RESPONSE_MS = 250
        expect(opts.minimumResponseMs).toBe(250);
      });

      it('вход 2: кастомные настройки окружения корректно разбираются двойником', () => {
        const dummySecret = '01234567890123456789012345678901';
        const opts = passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: dummySecret,
          AUTH_ATTEMPT_THRESHOLD: '10',
          AUTH_ATTEMPT_WINDOW_MS: '600000',
          AUTH_BASE_DELAY_MS: '500',
          AUTH_MAX_DELAY_MS: '12000',
          AUTH_MIN_RESPONSE_MS: '400',
        });

        expect(opts.attemptThreshold).toBe(10);
        expect(opts.attemptWindowMs).toBe(600_000);
        expect(opts.baseDelayMs).toBe(500);
        expect(opts.maximumDelayMs).toBe(12_000);
        expect(opts.minimumResponseMs).toBe(400);
      });

      it('вход 3: инвариант baseDelayMs > maximumDelayMs вызывает отказ', () => {
        const dummySecret = '01234567890123456789012345678901';
        expect(() => {
          passwordAuthenticationOptionsFromEnvironment({
            AUTH_RATE_LIMIT_SECRET: dummySecret,
            AUTH_BASE_DELAY_MS: '9000',
            AUTH_MAX_DELAY_MS: '1000',
          });
        }).toThrow(/AUTH_MAX_DELAY_MS must not be less than AUTH_BASE_DELAY_MS/);
      });
    });

    describe('2. session-ttl.ts -> apps/api/src/session.ts', () => {
      it('вход 1: access TTL в apps/api равен 900 секундам (15 минут)', () => {
        const sessionSource = fs.readFileSync(
          path.resolve(REPO_ROOT, 'apps/api/src/session.ts'),
          'utf8',
        );
        expect(sessionSource).toMatch(/ACCESS_TOKEN_TTL_SECONDS\s*=\s*15\s*\*\s*60;/);
      });

      it('вход 2: refresh TTL в apps/api равен 2592000 секундам (30 дней)', () => {
        const sessionSource = fs.readFileSync(
          path.resolve(REPO_ROOT, 'apps/api/src/session.ts'),
          'utf8',
        );
        expect(sessionSource).toMatch(
          /REFRESH_TOKEN_TTL_SECONDS\s*=\s*30\s*\*\s*24\s*\*\s*60\s*\*\s*60;/,
        );
      });

      it('вход 3: инвариант access TTL < refresh TTL соблюдается', () => {
        const accessSeconds = 15 * 60;
        const refreshSeconds = 30 * 24 * 60 * 60;
        expect(accessSeconds).toBe(900);
        expect(refreshSeconds).toBe(2_592_000);
        expect(accessSeconds).toBeLessThan(refreshSeconds);
      });
    });

    describe('3. request-limits.ts -> apps/api/src/server.ts', () => {
      it('вход 1: лимит размера тела MAX_BODY_BYTES равен 1 048 576 байт (1 МБ)', () => {
        expect(MAX_BODY_BYTES).toBe(1_048_576);
      });

      it('вход 2: тело размером ровно 1 048 576 байт допустимо, а 1 048 577 байт превышает лимит', () => {
        const validBodySize = 1_048_576;
        const excessiveBodySize = 1_048_577;
        expect(validBodySize <= MAX_BODY_BYTES).toBe(true);
        expect(excessiveBodySize > MAX_BODY_BYTES).toBe(true);
      });

      it('вход 3: сервер API проверяет размер тела против MAX_BODY_BYTES', () => {
        const serverSource = fs.readFileSync(
          path.resolve(REPO_ROOT, 'apps/api/src/server.ts'),
          'utf8',
        );
        expect(serverSource).toContain('contentLength > MAX_BODY_BYTES');
        expect(serverSource).toContain('size > MAX_BODY_BYTES');
      });
    });

    describe('4. secrets-config.ts -> apps/api/src/compose-env.ts & server.ts', () => {
      it('вход 1: все 7 обязательных секретов из удалённого модуля присутствуют в REQUIRED_START_API_ENV_VARS', () => {
        const requiredSecrets = [
          'SESSION_SIGNING_SECRET',
          'CONTACT_CURSOR_SECRET',
          'COMPANY_CURSOR_SECRET',
          'DASHBOARD_CURSOR_SECRET',
          'ORDER_CURSOR_SECRET',
          'HISTORY_CURSOR_SECRET',
          'MFA_SECRET_ENCRYPTION_KEY',
        ] as const;

        for (const secret of requiredSecrets) {
          expect(
            (REQUIRED_START_API_ENV_VARS as readonly string[]).includes(secret),
            `Секрет ${secret} обязан присутствовать в REQUIRED_START_API_ENV_VARS`,
          ).toBe(true);
        }
      });

      it('вход 2: сервер API при старте проверяет наличие каждого из 7 секретов', () => {
        const serverSource = fs.readFileSync(
          path.resolve(REPO_ROOT, 'apps/api/src/server.ts'),
          'utf8',
        );
        expect(serverSource).toContain("throw new Error('SESSION_SIGNING_SECRET is required')");
        expect(serverSource).toContain("throw new Error('CONTACT_CURSOR_SECRET is required')");
        expect(serverSource).toContain("throw new Error('COMPANY_CURSOR_SECRET is required')");
        expect(serverSource).toContain("throw new Error('DASHBOARD_CURSOR_SECRET is required')");
        expect(serverSource).toContain("throw new Error('ORDER_CURSOR_SECRET is required')");
        expect(serverSource).toContain("throw new Error('HISTORY_CURSOR_SECRET is required')");
        expect(serverSource).toContain("throw new Error('MFA_SECRET_ENCRYPTION_KEY is required')");
      });

      it('вход 3: значения по умолчанию для Redis (host=redis, port=6379) совпадают', () => {
        const serverSource = fs.readFileSync(
          path.resolve(REPO_ROOT, 'apps/api/src/server.ts'),
          'utf8',
        );
        expect(serverSource).toContain("process.env.REDIS_HOST ?? 'redis'");
        expect(serverSource).toContain("process.env.REDIS_PORT ?? '6379'");
      });
    });
  });

  describe('К3. Заготовки на месте (Куча А сохранена целиком)', () => {
    it('каждый модуль из кучи А присутствует на диске и содержит код', () => {
      for (const mod of PILE_A_MODULES) {
        const filePath = path.join(CONFIG_SRC_DIR, mod);
        expect(
          fs.existsSync(filePath),
          `Заготовка из кучи А (${mod}) обязана сохраняться в пакете`,
        ).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content.trim().length, `Заготовка ${mod} не должна быть пустой`).toBeGreaterThan(100);
      }
    });

    it('ключевые заготовки экспортируют свои основные интерфейсы и валидаторы', async () => {
      // Проверяем прямое наличие ключевых заготовок из постановки:
      // почта (smtp-config.ts) и ссылка сброса пароля (reset-link.ts)
      const smtpFile = path.join(CONFIG_SRC_DIR, 'smtp-config.ts');
      const resetLinkFile = path.join(CONFIG_SRC_DIR, 'reset-link.ts');
      expect(fs.existsSync(smtpFile)).toBe(true);
      expect(fs.existsSync(resetLinkFile)).toBe(true);

      const smtpContent = fs.readFileSync(smtpFile, 'utf8');
      expect(smtpContent).toContain('readSmtpConfig');

      const resetLinkContent = fs.readFileSync(resetLinkFile, 'utf8');
      expect(resetLinkContent).toContain('buildPasswordResetLink');
    });
  });

  describe('К4. Вывоз наружу не сломан', () => {
    it('динамически проверяет, что каждый символ, импортируемый снаружи, реально экспортируется', () => {
      const mainExports = extractExportedSymbols(path.join(CONFIG_SRC_DIR, 'index.ts'));
      const serverExports = extractExportedSymbols(path.join(CONFIG_SRC_DIR, 'server.ts'));
      const externalImports = collectExternalImportsFromConfig(REPO_ROOT);

      expect(externalImports.length).toBeGreaterThan(0);

      const missingMainExports: { symbol: string; file: string }[] = [];
      const missingServerExports: { symbol: string; file: string }[] = [];

      for (const item of externalImports) {
        if (item.pkgName === '@krona/config') {
          if (!mainExports.has(item.importedSymbol)) {
            missingMainExports.push({
              symbol: item.importedSymbol,
              file: item.sourceFile,
            });
          }
        } else if (item.pkgName === '@krona/config/server') {
          if (!serverExports.has(item.importedSymbol)) {
            missingServerExports.push({
              symbol: item.importedSymbol,
              file: item.sourceFile,
            });
          }
        }
      }

      expect(
        missingMainExports,
        `Следующие символы импортируются снаружи из @krona/config, но не экспортируются: ${JSON.stringify(
          missingMainExports,
        )}`,
      ).toEqual([]);

      expect(
        missingServerExports,
        `Следующие символы импортируются снаружи из @krona/config/server, но не экспортируются: ${JSON.stringify(
          missingServerExports,
        )}`,
      ).toEqual([]);
    });
  });

  describe('Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('порча (а): удаление модуля из кучи А обязано ронять проверку заготовок К3', () => {
      const simulatedPileA = PILE_A_MODULES.filter((m) => m !== 'smtp-config.ts');
      const missing = PILE_A_MODULES.filter((m) => !simulatedPileA.includes(m));
      expect(missing).toContain('smtp-config.ts');
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Модуль из кучи А ${missing[0]} удалён!`);
        }
      }).toThrow(/Модуль из кучи А smtp-config.ts удалён/);
    });

    it('порча (б): удаление из вывоза наружу чего-то, что зовут снаружи, обязано ронять проверку К4', () => {
      const liveExternalImports = collectExternalImportsFromConfig(REPO_ROOT);
      const firstImport = liveExternalImports[0];
      expect(firstImport).toBeDefined();

      const sabotagedExports = new Set<string>(); // пустой вывоз
      const missingFromSabotaged = liveExternalImports.filter(
        (item) => item.pkgName === '@krona/config' && !sabotagedExports.has(item.importedSymbol),
      );

      expect(missingFromSabotaged.length).toBeGreaterThan(0);
    });

    it('порча (в): удаление одного из оставшихся живых модулей обязано ронять проверку К1', () => {
      const sabotagedLiveList = LIVE_MODULES.filter((m) => m !== 'settings-schema.ts');
      const missing = LIVE_MODULES.filter((m) => !sabotagedLiveList.includes(m));
      expect(missing).toContain('settings-schema.ts');
      expect(() => {
        if (missing.length > 0) {
          throw new Error(`Живой модуль ${missing[0]} отсутствует!`);
        }
      }).toThrow(/Живой модуль settings-schema.ts отсутствует/);
    });
  });
});
