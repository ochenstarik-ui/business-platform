import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as workerExports from '../src/index.js';
import * as httpDeliveryExports from '../src/http-delivery.js';

// Normalization helper for cross-platform file paths (Windows vs Linux runner)
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const workerSrcDir = normalizePath(path.resolve(__dirname, '../src'));

function getWorkerSrcFiles(): string[] {
  const entries = fs.readdirSync(workerSrcDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => normalizePath(path.join(workerSrcDir, e.name)));
}

interface AliasAssignmentFinding {
  readonly file: string;
  readonly aliasName: string;
  readonly rhsName: string;
  readonly line: number;
}

export function findExportedAliasesInAst(code: string, fileName = 'file.ts'): AliasAssignmentFinding[] {
  const sf = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, true);
  const exportedFromClauses = new Set<string>();

  sf.forEachChild((node) => {
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const el of node.exportClause.elements) {
        exportedFromClauses.add(el.name.text);
      }
    }
  });

  const findings: AliasAssignmentFinding[] = [];

  sf.forEachChild((node) => {
    const isExported =
      Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));

    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer && ts.isIdentifier(decl.initializer)) {
          const varName = decl.name.text;
          const rhsName = decl.initializer.text;
          const isDirectlyExported = isExported || exportedFromClauses.has(varName);

          if (isDirectlyExported) {
            findings.push({
              file: normalizePath(path.basename(fileName)),
              aliasName: varName,
              rhsName,
              line: sf.getLineAndCharacterOfPosition(decl.getStart(sf)).line + 1,
            });
          }
        }
      }
    }

    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const el of node.exportClause.elements) {
        if (!el.isTypeOnly && el.propertyName && ts.isIdentifier(el.propertyName)) {
          findings.push({
            file: normalizePath(path.basename(fileName)),
            aliasName: el.name.text,
            rhsName: el.propertyName.text,
            line: sf.getLineAndCharacterOfPosition(el.getStart(sf)).line + 1,
          });
        }
      }
    }
  });

  return findings;
}

function findExportedAliasesInFile(filePath: string): AliasAssignmentFinding[] {
  const code = fs.readFileSync(filePath, 'utf-8');
  return findExportedAliasesInAst(code, filePath);
}

function findDuplicateRuntimeExports(
  mod: Record<string, unknown>,
): Array<{ readonly names: string[]; readonly valueType: string }> {
  const refs = new Map<unknown, string[]>();
  for (const [key, value] of Object.entries(mod)) {
    if (typeof value === 'function' || (typeof value === 'object' && value !== null)) {
      const list = refs.get(value) ?? [];
      list.push(key);
      refs.set(value, list);
    }
  }

  const duplicates: Array<{ readonly names: string[]; readonly valueType: string }> = [];
  for (const [ref, names] of refs.entries()) {
    if (names.length > 1) {
      duplicates.push({ names, valueType: typeof ref });
    }
  }
  return duplicates;
}

describe('FND-WRK-13 — Single name for delivery and RHS alias prevention guard', () => {
  describe('Acceptance Criterion 1: Single canonical name for delivery', () => {
    it('finds exactly one name for event delivery across apps/worker/src (deliverHttpEvent)', () => {
      expect(typeof workerExports.deliverHttpEvent).toBe('function');
      expect(typeof httpDeliveryExports.deliverHttpEvent).toBe('function');
      expect(workerExports.deliverHttpEvent).toBe(httpDeliveryExports.deliverHttpEvent);
    });

    it('ensures none of the removed alias names exist in apps/worker/src', () => {
      const removedNames = [
        'deliverEventToModule',
        'deliverToModule',
        'httpDeliveryHandler',
        'createModuleDeliveryHandler',
      ];

      const files = getWorkerSrcFiles();
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf-8');
        for (const name of removedNames) {
          const regex = new RegExp(`\\b${name}\\b`);
          expect(
            regex.test(content),
            `Removed alias '${name}' must not appear in src file ${normalizePath(path.basename(file))}`,
          ).toBe(false);
        }
      }
    });

    it('ensures removed aliases are not present on module runtime exports', () => {
      const removedNames = [
        'deliverEventToModule',
        'deliverToModule',
        'httpDeliveryHandler',
        'createModuleDeliveryHandler',
      ];

      for (const name of removedNames) {
        expect(name in workerExports).toBe(false);
        expect(name in httpDeliveryExports).toBe(false);
      }
    });
  });

  describe('Acceptance Criterion 2: RHS assignment guard across all exported facilities', () => {
    it('detects no exported alias assignments (export const X = Y) across all apps/worker/src files', () => {
      const files = getWorkerSrcFiles();
      const allFindings: AliasAssignmentFinding[] = [];

      for (const file of files) {
        const findings = findExportedAliasesInFile(file);
        allFindings.push(...findings);
      }

      expect(
        allFindings,
        `Expected 0 exported alias assignments in apps/worker/src, but found: ${JSON.stringify(allFindings, null, 2)}`,
      ).toHaveLength(0);
    });

    it('detects no duplicate runtime function or object exports in index.ts and http-delivery.ts', () => {
      const indexDuplicates = findDuplicateRuntimeExports(workerExports);
      expect(
        indexDuplicates,
        `Expected no duplicate function/object exports in index.ts, found: ${JSON.stringify(indexDuplicates)}`,
      ).toHaveLength(0);

      const deliveryDuplicates = findDuplicateRuntimeExports(httpDeliveryExports);
      expect(
        deliveryDuplicates,
        `Expected no duplicate function/object exports in http-delivery.ts, found: ${JSON.stringify(deliveryDuplicates)}`,
      ).toHaveLength(0);
    });
  });

  describe('Acceptance Criterion 3: Mutation proof for RHS alias detection', () => {
    it('guard catches mutation 1: second name introduced for delivery (export const X = deliverHttpEvent)', () => {
      const mutatedCode = `
        export async function deliverHttpEvent() {}
        export const deliverEventToModule = deliverHttpEvent;
      `;
      const findings = findExportedAliasesInAst(mutatedCode, 'mutated-delivery.ts');
      expect(findings).toHaveLength(1);
      expect(findings[0]?.aliasName).toBe('deliverEventToModule');
      expect(findings[0]?.rhsName).toBe('deliverHttpEvent');
    });

    it('guard catches mutation 2: second name introduced for other facility (export const X = createHttpDeliveryHandler)', () => {
      const mutatedCode = `
        export function createHttpDeliveryHandler() {}
        export const createModuleDeliveryHandler = createHttpDeliveryHandler;
      `;
      const findings = findExportedAliasesInAst(mutatedCode, 'mutated-factory.ts');
      expect(findings).toHaveLength(1);
      expect(findings[0]?.aliasName).toBe('createModuleDeliveryHandler');
      expect(findings[0]?.rhsName).toBe('createHttpDeliveryHandler');
    });

    it('guard catches mutation with arbitrary new alias name on RHS without prior knowledge of name', () => {
      const mutatedCode = `
        export function startWorker() {}
        export const anyNewRandomAlias = startWorker;
      `;
      const findings = findExportedAliasesInAst(mutatedCode, 'mutated-worker.ts');
      expect(findings).toHaveLength(1);
      expect(findings[0]?.aliasName).toBe('anyNewRandomAlias');
      expect(findings[0]?.rhsName).toBe('startWorker');
    });

    it('guard catches re-export alias (export { Y as X }) without prior knowledge of name', () => {
      const mutatedCode = `
        function parseDuration() {}
        export { parseDuration as parseDurationMs };
      `;
      const findings = findExportedAliasesInAst(mutatedCode, 'mutated-reexport.ts');
      expect(findings).toHaveLength(1);
      expect(findings[0]?.aliasName).toBe('parseDurationMs');
      expect(findings[0]?.rhsName).toBe('parseDuration');
    });
  });
});
