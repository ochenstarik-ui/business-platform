import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import {
  createWorkerPass,
  type WorkerDbConnection,
  type WorkerDbPool,
  type WorkerLogger,
  type WorkerPassError,
  type WorkerQueryResult,
} from '../src/index.js';
import { errorMessage } from '../src/error-message.js';
import * as workerSurface from '../src/index.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  type RepoSourceFile,
} from '../../../tests/repeat-guard.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));
const REPO_ROOT = normalizePath(path.resolve(__dirname, '../../..'));

function getAllWorkerSrcTsFiles(dir: string = WORKER_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = normalizePath(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllWorkerSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

interface DefinitionViolation {
  readonly file: string;
  readonly line: number;
  readonly snippet: string;
}

function findErrorMessageDefinitions(sourceCode: string, filePath: string): DefinitionViolation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: DefinitionViolation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'errorMessage') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'errorMessage'
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    } else if (ts.isClassDeclaration(node) && node.name?.text === 'errorMessage') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

interface LogRecord {
  readonly level: 'info' | 'warn' | 'error';
  readonly args: readonly unknown[];
}

function createMockLogger(): WorkerLogger & { readonly records: LogRecord[] } {
  const records: LogRecord[] = [];
  return {
    records,
    info: (...args) => records.push({ level: 'info', args }),
    warn: (...args) => records.push({ level: 'warn', args }),
    error: (...args) => records.push({ level: 'error', args }),
  };
}

describe('FND-WRK-19: Сведение errorMessage в работнике к одной копии', () => {
  describe('К1: Во всём apps/worker/src ровно одно определение errorMessage — в error-message.ts', () => {
    it('во всём apps/worker/src ровно одно определение errorMessage, и оно расположено в error-message.ts', () => {
      const allFiles = getAllWorkerSrcTsFiles();
      expect(allFiles.length).toBeGreaterThan(0);

      const allDefinitions: DefinitionViolation[] = [];
      for (const file of allFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const defs = findErrorMessageDefinitions(content, file);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидалось ровно одно определение errorMessage во всём apps/worker/src, обнаружено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      const singleDef = allDefinitions[0]!;
      expect(singleDef.file).toMatch(/\/apps\/worker\/src\/error-message\.ts$/);
    });

    it('файлы apps/worker/src/main.ts и apps/worker/src/worker-pass.ts не содержат собственных определений errorMessage', () => {
      const mainPath = normalizePath(path.resolve(WORKER_SRC_DIR, 'main.ts'));
      const passPath = normalizePath(path.resolve(WORKER_SRC_DIR, 'worker-pass.ts'));

      const mainContent = fs.readFileSync(mainPath, 'utf8');
      const passContent = fs.readFileSync(passPath, 'utf8');

      expect(findErrorMessageDefinitions(mainContent, mainPath)).toHaveLength(0);
      expect(findErrorMessageDefinitions(passContent, passPath)).toHaveLength(0);
    });

    it('функция errorMessage не вынесена в публичный вход работника (apps/worker/src/index.ts)', () => {
      expect('errorMessage' in workerSurface).toBe(false);

      const indexPath = normalizePath(path.resolve(WORKER_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf8');
      expect(findErrorMessageDefinitions(indexContent, indexPath)).toHaveLength(0);
      expect(indexContent).not.toMatch(/\berrorMessage\b/);
    });

    it('мутационный тест: анализатор определений надёжно обнаруживает объявление функции или переменной errorMessage', () => {
      const dummyFunction = 'function errorMessage(error: unknown): string { return String(error); }';
      const dummyConst = 'const errorMessage = (error: unknown) => String(error);';
      const dummyClass = 'class errorMessage {}';

      expect(findErrorMessageDefinitions(dummyFunction, 'apps/worker/src/mock1.ts')).toHaveLength(1);
      expect(findErrorMessageDefinitions(dummyConst, 'apps/worker/src/mock2.ts')).toHaveLength(1);
      expect(findErrorMessageDefinitions(dummyClass, 'apps/worker/src/mock3.ts')).toHaveLength(1);
    });
  });

  describe('К2: errorMessage занесён в реестр сторожа на повторы (tests/repeat-guard.ts)', () => {
    it('CONSOLIDATED_REGISTRY содержит запись для errorMessage с правильным домом и областью', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'errorMessage');
      expect(item, 'Символ errorMessage обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(normalizePath(item!.canonicalFile)).toBe('apps/worker/src/error-message.ts');
      expect(normalizePath(item!.scope ?? '')).toBe('apps/worker/src');
    });

    it('сторож повторов checkRepeats подтверждает отсутствие дубликатов errorMessage в apps/worker/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'errorMessage')!;
      const result = checkRepeats({ registry: [item] });
      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it('мутационный тест: сторож повторов роняет проверку при появлении второго определения в apps/worker/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'errorMessage')!;
      const canonicalMock: RepoSourceFile = {
        fullPath: normalizePath(path.resolve(REPO_ROOT, item.canonicalFile)),
        relativePath: item.canonicalFile,
        repoRelativePath: `/${item.canonicalFile}`,
        content: 'export function errorMessage(error: unknown): string { return ""; }',
        extension: '.ts',
      };
      const duplicateMock: RepoSourceFile = {
        fullPath: normalizePath(path.resolve(REPO_ROOT, 'apps/worker/src/extra.ts')),
        relativePath: 'apps/worker/src/extra.ts',
        repoRelativePath: '/apps/worker/src/extra.ts',
        content: 'function errorMessage(error: unknown) { return String(error); }',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [item],
        files: [canonicalMock, duplicateMock],
      });

      expect(result.ok).toBe(false);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0]!.symbol).toBe('errorMessage');
      expect(normalizePath(result.violations[0]!.violatingFile)).toBe('apps/worker/src/extra.ts');
      expect(normalizePath(result.violations[0]!.canonicalFile)).toBe('apps/worker/src/error-message.ts');
    });
  });

  describe('К3: Поведение errorMessage', () => {
    it('для экземпляра Error возвращает error.message', () => {
      expect(errorMessage(new Error('something broke'))).toBe('something broke');
      expect(errorMessage(new TypeError('type mismatch'))).toBe('type mismatch');
      expect(errorMessage(new RangeError('out of bounds'))).toBe('out of bounds');
      expect(errorMessage(new SyntaxError('syntax invalid'))).toBe('syntax invalid');

      class DomainError extends Error {}
      expect(errorMessage(new DomainError('domain failure'))).toBe('domain failure');
      expect(errorMessage(new Error(''))).toBe('');
    });

    it('для строки возвращает саму строку', () => {
      expect(errorMessage('plain string error')).toBe('plain string error');
      expect(errorMessage('error: connection lost')).toBe('error: connection lost');
      expect(errorMessage('')).toBe('');
    });

    it('для null возвращает "null"', () => {
      expect(errorMessage(null)).toBe('null');
    });

    it('для undefined возвращает "undefined"', () => {
      expect(errorMessage(undefined)).toBe('undefined');
    });

    it('для чисел, булевых значений, объектов и символов возвращает результат String(x)', () => {
      expect(errorMessage(42)).toBe('42');
      expect(errorMessage(0)).toBe('0');
      expect(errorMessage(-1)).toBe('-1');
      expect(errorMessage(NaN)).toBe('NaN');
      expect(errorMessage(true)).toBe('true');
      expect(errorMessage(false)).toBe('false');
      expect(errorMessage({})).toBe('[object Object]');
      expect(errorMessage({ message: 'not an Error subclass' })).toBe('[object Object]');
      expect(errorMessage({ toString: () => 'custom-object-string' })).toBe('custom-object-string');
      expect(errorMessage(Symbol('my-symbol'))).toBe('Symbol(my-symbol)');
      expect(errorMessage(999999999999999999n)).toBe('999999999999999999');
    });
  });

  describe('К4: Потребитель, получив ошибку-строку (не Error), записывает её текст в журнал или результат прохода', () => {
    it('createWorkerPass при падении запроса базы со строковой ошибкой фиксирует её текст в журнале и результате прохода', async () => {
      const TENANT_1 = '01J80000000000000000000001';
      const customStringError = 'DATABASE_CONNECTION_RESET_STRING_ERROR';

      let queryCalls = 0;
      const fakeConnection: WorkerDbConnection = {
        async query<Row extends Record<string, unknown> = Record<string, unknown>>(
          _sql: string,
          _params?: readonly unknown[],
        ): Promise<WorkerQueryResult<Row>> {
          queryCalls += 1;
          // Имитируем выброс ошибки-строки (не Error)
          throw customStringError;
        },
        release() {},
      };

      const fakePool: WorkerDbPool = {
        async connect(): Promise<WorkerDbConnection> {
          return fakeConnection;
        },
        async end() {},
      };

      const logger = createMockLogger();

      const pass = createWorkerPass({
        pool: fakePool,
        listTenantIds: async () => [TENANT_1],
        config: { batchSize: 5, concurrency: 1 },
        logger,
        fetch: async () => new Response(null, { status: 200 }),
      });

      const result = await pass();

      expect(result.ok).toBe(false);
      expect(queryCalls).toBeGreaterThan(0);

      // Проверяем К4: текст ошибки-строки зафиксирован в результате прохода и в журнале
      const stringifiedResult = JSON.stringify(result);
      const stringifiedLogs = JSON.stringify(logger.records);

      const foundInResult = stringifiedResult.includes(customStringError);
      const foundInLogs = stringifiedLogs.includes(customStringError);

      expect(
        foundInResult,
        `Текст ошибки-строки "${customStringError}" обязан присутствовать в результате прохода: ${stringifiedResult}`,
      ).toBe(true);

      expect(
        foundInLogs,
        `Текст ошибки-строки "${customStringError}" обязан присутствовать в журнале: ${stringifiedLogs}`,
      ).toBe(true);

      // Проверяем запись в failures результата прохода
      if (!result.ok) {
        const passError = result.error as WorkerPassError;
        expect(passError.failures).toBeDefined();
        expect(passError.failures.length).toBeGreaterThan(0);
        expect(passError.failures[0]!.tenantId).toBe(TENANT_1);
        expect(passError.failures[0]!.error).toBe(customStringError);
      }

      // Проверяем, что в журнале зафиксировано событие уровня error
      expect(logger.records.some((rec) => rec.level === 'error')).toBe(true);
    });

    it('createWorkerPass при другой строковой ошибке (нестандартный текст) передаёт его без искажений', async () => {
      const TENANT_2 = '01J80000000000000000000002';
      const arbitraryStringError = 'raw string failure: socket hangup 502';

      const fakeConnection: WorkerDbConnection = {
        async query(): Promise<WorkerQueryResult<never>> {
          throw arbitraryStringError;
        },
        release() {},
      };

      const fakePool: WorkerDbPool = {
        async connect(): Promise<WorkerDbConnection> {
          return fakeConnection;
        },
        async end() {},
      };

      const logger = createMockLogger();

      const pass = createWorkerPass({
        pool: fakePool,
        listTenantIds: async () => [TENANT_2],
        config: { batchSize: 5, concurrency: 1 },
        logger,
        fetch: async () => new Response(null, { status: 200 }),
      });

      const result = await pass();
      expect(result.ok).toBe(false);

      if (!result.ok) {
        const passError = result.error as WorkerPassError;
        expect(passError.failures[0]!.error).toBe(arbitraryStringError);
      }

      const stringifiedLogs = JSON.stringify(logger.records);
      expect(stringifiedLogs).toContain(arbitraryStringError);
    });
  });
});
