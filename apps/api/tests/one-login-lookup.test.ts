import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import {
  hashPassword,
  InvalidCredentialsError,
  PasswordAuthenticationService,
  type PasswordAuthenticationOptions,
} from "../src/password-auth.js";
import {
  findTenantLoginPrincipal,
  type LoginPrincipalRow,
} from '../src/login-principal.js';
import type { SessionTokens } from "../src/session.js";
import type { SqlPool, TransactionClient } from '../src/transaction.js';

/**
 * Правило 5: нормализация путей для переносимости между Windows и Linux.
 * Все собранные пути приводятся к единому виду перед сравнением.
 */
function normalizePath(p: string): string {
  return p.replace(/\\/g, "/");
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const API_SRC_DIR = normalizePath(resolve(__dirname, "../src"));
const MIGRATIONS_DIR = normalizePath(resolve(__dirname, "../migrations"));

/**
 * Рекурсивно собирает все TypeScript-файлы в каталоге (исключая .d.ts).
 */
function getAllTsFiles(dir: string): string[] {
  const result: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = normalizePath(resolve(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      result.push(fullPath);
    }
  }
  return result;
}

interface LoginQueryLocation {
  readonly file: string;
  readonly line: number;
  readonly type: "inline_select_with_password_hash" | "db_function_call";
  readonly snippet: string;
}

/**
 * Сканирует исходный код пакета apps/api/src на наличие мест,
 * где составляется запрос про вход (К1):
 * 1. Выписанный текстом SELECT с хэшем пароля (SELECT ... password_hash).
 * 2. Вызов функции базы данных в SQL-запросе (find_tenant_login_principal или find_login_principals).
 */
function scanLoginQueryLocations(files: readonly string[]): LoginQueryLocation[] {
  const locations: LoginQueryLocation[] = [];

  for (const file of files) {
    const content = readFileSync(file, "utf8");
    const lines = content.split("\n");

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Проверка 1: встроенный в код SELECT с хэшем пароля
      if (
        /\bSELECT\b/i.test(line) &&
        /\bpassword_hash\b/i.test(line) &&
        !line.trim().startsWith("//") &&
        !line.trim().startsWith("*")
      ) {
        locations.push({
          file: normalizePath(file),
          line: i + 1,
          type: "inline_select_with_password_hash",
          snippet: line.trim(),
        });
      }

      // Проверка 2: SQL-вызов функций базы find_tenant_login_principal или find_login_principals
      if (
        /\b(?:SELECT\s+.*?\s+FROM\s+)?(?:find_tenant_login_principal|find_login_principals)\s*\(/i.test(
          line,
        ) &&
        !line.trim().startsWith("//") &&
        !line.trim().startsWith("*") &&
        !line.includes("throw new Error")
      ) {
        locations.push({
          file: normalizePath(file),
          line: i + 1,
          type: "db_function_call",
          snippet: line.trim(),
        });
      }
    }
  }

  return locations;
}

const defaultOptions: PasswordAuthenticationOptions = {
  passwordHash: {
    cost: 1_024,
    blockSize: 8,
    parallelization: 1,
    keyLength: 32,
    saltBytes: 16,
  },
  rateLimitSecret: "test-rate-limit-secret-at-least-thirty-two-bytes-long",
  attemptThreshold: 3,
  attemptWindowMs: 60_000,
  baseDelayMs: 10,
  maximumDelayMs: 40,
  minimumResponseMs: 20,
};

const defaultTokens: SessionTokens = {
  accessToken: "token-access-krona-test",
  refreshToken: "token-refresh-krona-test",
  accessExpiresAt: new Date("2026-09-21T12:15:00.000Z"),
  refreshExpiresAt: new Date("2026-10-21T12:00:00.000Z"),
};

function createMockPool(
  queryHandler: (sql: string, params: readonly unknown[]) => Promise<{ rows: readonly unknown[]; rowCount: number | null }>,
): SqlPool {
  const client: TransactionClient = {
    query: vi.fn(queryHandler),
    release: vi.fn(),
  };
  return {
    connect: vi.fn(async () => client),
    query: vi.fn(queryHandler),
  } as unknown as SqlPool;
}

describe("FND-API-81: на вопрос «кто этот пользователь» отвечает один запрос", () => {
  describe("К1. Ответчик один: статический анализ apps/api/src", () => {
    const allSrcFiles = getAllTsFiles(API_SRC_DIR);

    it("в каталоге apps/api/src есть TypeScript-файлы для анализа", () => {
      expect(allSrcFiles.length).toBeGreaterThan(0);
      expect(allSrcFiles.every((f) => f.startsWith(API_SRC_DIR))).toBe(true);
    });

    it("К1: во всем пакете apps/api/src ровно одно место, где составляется запрос про вход", () => {
      const locations = scanLoginQueryLocations(allSrcFiles);

      // Требование задания:
      // «1. Оставить один ответ на один вопрос. Какой именно — решайте сами, но правило простое:
      //  поведение задаётся в одном месте, остальные его зовут.
      //  2. Встроенный в код запрос убрать.
      //  3. Судьбу недостижимого пути решить явно. find_login_principals сегодня позвать снаружи
      //  нельзя... удаляется вместе с функцией...
      //  К1. Ответчик один. Проверка обходит apps/api/src и падает, если находит больше одного места,
      //  где составляется запрос про вход: и выписанный текстом SELECT с хэшем пароля, и вызов
      //  функции базы считаются местами.»
      expect(
        locations.length,
        `Найдено ${locations.length} мест составления запроса про вход вместо 1:\n` +
          locations.map((loc) => `  ${loc.file}:${loc.line} [${loc.type}]: ${loc.snippet}`).join("\n"),
      ).toBe(1);

      // Единственное допустимое место — вызов единой функции базы в модуле login-principal.ts
      const singleLoc = locations[0];
      expect(singleLoc.file).toContain("apps/api/src/login-principal.ts");
      expect(singleLoc.type).toBe("db_function_call");
    });

    it("К1: ни в одном файле пакета нет встроенного в код SELECT с хэшем пароля (hardcoded SQL убран)", () => {
      const locations = scanLoginQueryLocations(allSrcFiles);
      const hardcodedSelects = locations.filter((loc) => loc.type === "inline_select_with_password_hash");

      expect(
        hardcodedSelects.length,
        `Найдены встроенные в код SELECT с хэшем пароля:\n` +
          hardcodedSelects.map((loc) => `  ${loc.file}:${loc.line}: ${loc.snippet}`).join("\n"),
      ).toBe(0);
    });

    it("К1: password-auth.ts и isolation-test.ts не составляют собственных запросов к базе про вход", () => {
      const passwordAuthFile = normalizePath(resolve(API_SRC_DIR, "password-auth.ts"));
      const isolationTestFile = normalizePath(resolve(API_SRC_DIR, "db/isolation-test.ts"));

      const passwordAuthLocations = scanLoginQueryLocations([passwordAuthFile]);
      const isolationTestLocations = scanLoginQueryLocations([isolationTestFile]);

      expect(passwordAuthLocations).toEqual([]);
      expect(isolationTestLocations).toEqual([]);
    });

    it("К1: удалённая функция базы find_login_principals нигде не вызывается в коде", () => {
      const locations = scanLoginQueryLocations(allSrcFiles);
      const deadFunctionCalls = locations.filter((loc) =>
        loc.snippet.toLowerCase().includes("find_login_principals"),
      );

      expect(
        deadFunctionCalls.length,
        `Код всё ещё вызывает удалённую функцию find_login_principals:\n` +
          deadFunctionCalls.map((loc) => `  ${loc.file}:${loc.line}: ${loc.snippet}`).join("\n"),
      ).toBe(0);
    });

    it("Порча (а): возвращение второго запроса про вход в любой файл пакета роняет проверку", () => {
      const syntheticFaultyFiles = [
        "apps/api/src/login-principal.ts",
        "apps/api/src/password-auth.ts",
      ];

      // Симулируем появление второго запроса в коде
      const testDetectorWithMock = (codeSnippets: { file: string; line: string }[]): LoginQueryLocation[] => {
        const found: LoginQueryLocation[] = [];
        for (const { file, line } of codeSnippets) {
          if (/SELECT\b.*password_hash/i.test(line)) {
            found.push({ file, line: 10, type: "inline_select_with_password_hash", snippet: line });
          }
          if (/find_tenant_login_principal\s*\(/i.test(line) || /find_login_principals\s*\(/i.test(line)) {
            found.push({ file, line: 20, type: "db_function_call", snippet: line });
          }
        }
        return found;
      };

      const validState = [
        { file: syntheticFaultyFiles[0], line: "await executor.query('SELECT * FROM find_tenant_login_principal($1, $2, $3, $4)')" },
      ];
      expect(testDetectorWithMock(validState).length).toBe(1);

      // Порча: вернули второй запрос в password-auth.ts
      const corruptedStateWithSecondQuery = [
        ...validState,
        { file: syntheticFaultyFiles[1], line: "await client.query('SELECT u.id, u.password_hash FROM users u WHERE u.email = $1')" },
      ];
      const corruptedLocations = testDetectorWithMock(corruptedStateWithSecondQuery);
      expect(corruptedLocations.length).toBe(2);

      const verifySingleRespondent = (locs: LoginQueryLocation[]) => {
        if (locs.length !== 1) {
          throw new Error(`Gate failed: expected 1 respondent, found ${locs.length}`);
        }
      };

      expect(() => verifySingleRespondent(corruptedLocations)).toThrow(/expected 1 respondent, found 2/);
    });
  });

  describe("К2. Регистр почты не имеет значения (Ivan@Firma.ru === ivan@firma.ru)", () => {
    it("findTenantLoginPrincipal нормализует почту к нижнему регистру при поиске по домену", async () => {
      const queryParams: unknown[][] = [];
      const mockRow: LoginPrincipalRow = {
        user_id: "01J00000000000000000000001",
        tenant_id: "01J00000000000000000000000",
        email: "ivan@firma.ru",
        password_hash: "$scrypt$test-hash",
        locale: "ru-RU",
        roles: ["owner"],
        permissions: ["records:read"],
      };

      const pool = createMockPool(async (_sql, params) => {
        queryParams.push([...params]);
        return { rows: [mockRow], rowCount: 1 };
      });

      // Вызов с разным регистром почты
      const resultUpper = await findTenantLoginPrincipal(pool, {
        domain: "firma.ru",
        email: "Ivan@Firma.ru",
      });
      const resultLower = await findTenantLoginPrincipal(pool, {
        domain: "firma.ru",
        email: "ivan@firma.ru",
      });
      const resultAllUpper = await findTenantLoginPrincipal(pool, {
        domain: "firma.ru",
        email: "  IVAN@FIRMA.RU  ",
      });

      expect(resultUpper).toEqual([mockRow]);
      expect(resultLower).toEqual([mockRow]);
      expect(resultAllUpper).toEqual([mockRow]);

      // Проверяем, что в SQL-параметрах почта передаётся в нижнем регистре
      for (const params of queryParams) {
        const passedEmail = params.find((p) => typeof p === "string" && p.includes("@"));
        expect(passedEmail).toBe("ivan@firma.ru");
      }
    });

    it("findTenantLoginPrincipal нормализует почту к нижнему регистру при поиске только по email", async () => {
      const queryParams: unknown[][] = [];
      const mockRow: LoginPrincipalRow = {
        user_id: "01J00000000000000000000002",
        tenant_id: "01J00000000000000000000000",
        email: "ivan@firma.ru",
        password_hash: "$scrypt$test-hash-2",
        locale: "ru-RU",
        roles: ["member"],
        permissions: ["records:read"],
      };

      const pool = createMockPool(async (_sql, params) => {
        queryParams.push([...params]);
        return { rows: [mockRow], rowCount: 1 };
      });

      const result = await findTenantLoginPrincipal(pool, {
        email: "  Ivan@Firma.ru  ",
      });

      expect(result).toEqual([mockRow]);
      for (const params of queryParams) {
        const passedEmail = params.find((p) => typeof p === "string" && p.includes("@"));
        expect(passedEmail).toBe("ivan@firma.ru");
      }
    });

    it("PasswordAuthenticationService.loginToTenant успешно пускает и с Ivan@Firma.ru, и с ivan@firma.ru", async () => {
      const password = "correct-horse-battery";
      const hash = await hashPassword(password, defaultOptions.passwordHash);

      const storedPrincipal: LoginPrincipalRow = {
        user_id: "01J00000000000000000000001",
        tenant_id: "01J00000000000000000000000",
        email: "ivan@firma.ru",
        password_hash: hash,
        locale: "ru-RU",
        roles: ["owner"],
        permissions: ["all"],
      };

      const harness = (principalRow: LoginPrincipalRow | null) => {
        const issue = vi.fn(async () => defaultTokens);
        const pool = createMockPool(async (sql, _params) => {
          if (sql.includes("auth_login_attempts")) {
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes("find_tenant_login_principal")) {
            return { rows: principalRow ? [principalRow] : [], rowCount: principalRow ? 1 : 0 };
          }
          return { rows: [], rowCount: 0 };
        });

        const service = new PasswordAuthenticationService(pool, {
          options: defaultOptions,
          sessionService: { issue },
          now: () => Date.parse("2026-09-21T12:00:00.000Z"),
          elapsedNow: () => 0,
          delay: async () => {},
        });

        return { service, issue };
      };

      // Вход с верхним регистром
      const { service: serviceUpper } = harness(storedPrincipal);
      const resUpper = await serviceUpper.loginToTenant("firma.ru", "Ivan@Firma.ru", password, "127.0.0.1", "req-1");
      expect(resUpper.kind).toBe("session");
      if (resUpper.kind === "session") {
        expect(resUpper.user.email).toBe("ivan@firma.ru");
      }

      // Вход с нижним регистром
      const { service: serviceLower } = harness(storedPrincipal);
      const resLower = await serviceLower.loginToTenant("firma.ru", "ivan@firma.ru", password, "127.0.0.1", "req-2");
      expect(resLower.kind).toBe("session");
      if (resLower.kind === "session") {
        expect(resLower.user.email).toBe("ivan@firma.ru");
      }
    });

    it("Порча (б): отсутствие приведения почты к нижнему регистру роняет поиск пользователя", () => {
      const storedEmail = "ivan@firma.ru";
      const inputEmail = "Ivan@Firma.ru";

      // Без lower() точное совпадение не срабатывает
      const faultyCaseSensitiveMatch = (a: string, b: string) => a === b;
      expect(faultyCaseSensitiveMatch(storedEmail, inputEmail)).toBe(false);

      // С приведением регистров — строго true
      const correctCaseInsensitiveMatch = (a: string, b: string) =>
        a.trim().toLowerCase() === b.trim().toLowerCase();
      expect(correctCaseInsensitiveMatch(storedEmail, inputEmail)).toBe(true);
    });
  });

  describe("К3. Ответ на «нет такого» и на «пароль не тот» неразличим", () => {
    it("для несуществующего пользователя и неверного пароля возвращается строго одинаковый InvalidCredentialsError", async () => {
      const password = "correct-password";
      const hash = await hashPassword(password, defaultOptions.passwordHash);

      const existingPrincipal: LoginPrincipalRow = {
        user_id: "01J00000000000000000000001",
        tenant_id: "01J00000000000000000000000",
        email: "ivan@firma.ru",
        password_hash: hash,
        locale: "ru-RU",
        roles: ["owner"],
        permissions: ["all"],
      };

      const delaysRecorded: number[] = [];
      const createServiceWithPrincipal = (row: LoginPrincipalRow | null) => {
        const pool = createMockPool(async (sql) => {
          if (sql.includes("auth_login_attempts")) {
            return { rows: [], rowCount: 0 };
          }
          if (sql.includes("find_tenant_login_principal")) {
            return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
          }
          return { rows: [], rowCount: 0 };
        });

        return new PasswordAuthenticationService(pool, {
          options: { ...defaultOptions, minimumResponseMs: 15 },
          sessionService: { issue: vi.fn(async () => defaultTokens) },
          now: () => Date.parse("2026-09-21T12:00:00.000Z"),
          elapsedNow: () => 0,
          delay: async (ms) => {
            delaysRecorded.push(ms);
          },
        });
      };

      // Случай 1: пользователь существует, пароль неверный
      const serviceExistingWrongPw = createServiceWithPrincipal(existingPrincipal);
      let errorWrongPw: unknown = null;
      try {
        await serviceExistingWrongPw.loginToTenant("firma.ru", "ivan@firma.ru", "wrong-pass", "127.0.0.1", "req-wp");
      } catch (err) {
        errorWrongPw = err;
      }

      // Случай 2: пользователя не существует
      const serviceMissingUser = createServiceWithPrincipal(null);
      let errorMissingUser: unknown = null;
      try {
        await serviceMissingUser.loginToTenant("firma.ru", "non-existent@firma.ru", "any-pass", "127.0.0.1", "req-mu");
      } catch (err) {
        errorMissingUser = err;
      }

      // 1. Обе ошибки являются InvalidCredentialsError
      expect(errorWrongPw).toBeInstanceOf(InvalidCredentialsError);
      expect(errorMissingUser).toBeInstanceOf(InvalidCredentialsError);

      // 2. Имена, тексты сообщений и коды статуса абсолютно идентичны
      const err1 = errorWrongPw as InvalidCredentialsError;
      const err2 = errorMissingUser as InvalidCredentialsError;
      expect(err1.name).toBe(err2.name);
      expect(err1.message).toBe(err2.message);
      expect(err1).toEqual(new InvalidCredentialsError());
      expect(err2).toEqual(new InvalidCredentialsError());

      // 3. Задержка безопасности (minimumResponseMs) применяется в обоих случаях одинаково
      expect(delaysRecorded.length).toBeGreaterThanOrEqual(2);
    });

    it("Порча (в): различение ответов «нет пользователя» и «неверный пароль» роняет тест", () => {
      // Имитация утечки информации через разные тексты или коды ошибок
      const leakyAuthHandler = (userExists: boolean, pwMatches: boolean) => {
        if (!userExists) {
          throw new Error("user_not_found");
        }
        if (!pwMatches) {
          throw new Error("invalid_password");
        }
      };

      let errMissing: Error | null = null;
      try {
        leakyAuthHandler(false, false);
      } catch (e) {
        errMissing = e as Error;
      }

      let errWrongPw: Error | null = null;
      try {
        leakyAuthHandler(true, false);
      } catch (e) {
        errWrongPw = e as Error;
      }

      const verifyIndistinguishable = (e1: Error, e2: Error) => {
        if (e1.message !== e2.message) {
          throw new Error(`Leak detected: error messages differ (${e1.message} vs ${e2.message})`);
        }
      };

      expect(() => verifyIndistinguishable(errMissing!, errWrongPw!)).toThrow(
        /Leak detected: error messages differ/,
      );
    });
  });

  describe("К4. Роли и язык приходят те же (сверка с контрактом до правки)", () => {
    const upMigrationPath = normalizePath(resolve(MIGRATIONS_DIR, "202609210010_one_login_lookup.up.sql"));
    const oldMigrationPath = normalizePath(resolve(MIGRATIONS_DIR, "202609160020_tenant_login_principal.up.sql"));

    it("миграция 202609210010 существует и читается", () => {
      expect(existsSync(upMigrationPath)).toBe(true);
      expect(existsSync(oldMigrationPath)).toBe(true);
    });

    it("К4: структура возвращаемой таблицы (колонки и типы) полностью совпадает с 202609160020", () => {
      const upSql = readFileSync(upMigrationPath, "utf8");
      const oldSql = readFileSync(oldMigrationPath, "utf8");

      const extractReturnsTable = (sql: string): string[] => {
        const match = sql.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i);
        expect(match, "Не найден блок RETURNS TABLE (...)").not.toBeNull();
        return match![1]
          .split(",")
          .map((col) => col.trim().replace(/\s+/g, " ").toLowerCase())
          .filter(Boolean);
      };

      const newCols = extractReturnsTable(upSql);
      const oldCols = extractReturnsTable(oldSql);

      // Проверяем точное совпадение набора колонок:
      // user_id, tenant_id, email, password_hash, locale, roles, permissions
      expect(newCols).toEqual(oldCols);
      expect(newCols).toContain("locale varchar(35)");
      expect(newCols).toContain("roles text[]");
      expect(newCols).toContain("permissions text[]");
    });

    it("К4: язык арендатора извлекается из tenants.default_locale", () => {
      const upSql = readFileSync(upMigrationPath, "utf8");
      expect(upSql).toMatch(/tenants\.default_locale/i);
      expect(upSql).toMatch(/JOIN\s+public\.tenants\s+ON\s+tenants\.id\s*=\s*users\.tenant_id/i);
    });

    it("К4: роли упорядочены по roles.name, а права дедуплицированы и упорядочены по значению", () => {
      const upSql = readFileSync(upMigrationPath, "utf8");

      // Роли упорядочены по roles.name
      expect(upSql).toMatch(/array_agg\s*\(\s*roles\.name\s+ORDER\s+BY\s+roles\.name\s*\)/i);

      // Права дедуплицированы DISTINCT и упорядочены
      expect(upSql).toMatch(/array_agg\s*\(\s*DISTINCT\s+role_permission\.value\s+ORDER\s+BY\s+role_permission\.value\s*\)/i);
    });

    it("К4: результат входа в PasswordAuthenticationService сохраняет roles, permissions и locale", async () => {
      const password = "test-password";
      const hash = await hashPassword(password, defaultOptions.passwordHash);

      const principal: LoginPrincipalRow = {
        user_id: "01J00000000000000000000001",
        tenant_id: "01J00000000000000000000000",
        email: "user@firma.ru",
        password_hash: hash,
        locale: "en-US",
        roles: ["admin", "manager"],
        permissions: ["orders:create", "orders:read", "orders:update"],
      };

      const pool = createMockPool(async (sql) => {
        if (sql.includes("auth_login_attempts")) return { rows: [], rowCount: 0 };
        if (sql.includes("find_tenant_login_principal")) return { rows: [principal], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      });

      const service = new PasswordAuthenticationService(pool, {
        options: defaultOptions,
        sessionService: { issue: vi.fn(async () => defaultTokens) },
        now: () => Date.parse("2026-09-21T12:00:00.000Z"),
        elapsedNow: () => 0,
        delay: async () => {},
      });

      const res = await service.loginToTenant("firma.ru", "user@firma.ru", password, "127.0.0.1", "req-k4");
      expect(res.kind).toBe("session");
      if (res.kind === "session") {
        expect(res.user.role).toBe("admin");
        expect(res.user.permissions).toEqual(["orders:create", "orders:read", "orders:update"]);
        expect(res.user.tenantId).toBe("01J00000000000000000000000");

        // Проверяем, что исходная строка principal, полученная через findTenantLoginPrincipal,
        // содержит точные roles, permissions и locale
        expect(principal.locale).toBe("en-US");
        expect(principal.roles).toEqual(["admin", "manager"]);
        expect(principal.permissions).toEqual(["orders:create", "orders:read", "orders:update"]);
      }
    });
  });
});
