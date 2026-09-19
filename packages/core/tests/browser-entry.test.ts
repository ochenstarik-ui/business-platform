import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builtinModules } from 'node:module';
import ts from 'typescript';
import * as browserEntry from '../src/index.browser';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const coreRoot = path.resolve(__dirname, '..');
const packageJsonPath = path.resolve(coreRoot, 'package.json');
const browserEntryPath = path.resolve(coreRoot, 'src/index.browser.ts');
const mainEntryPath = path.resolve(coreRoot, 'src/index.ts');

const nodeBuiltins = new Set<string>([
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m : `node:${m}`)),
]);

interface DependencyFinding {
  file: string;
  specifier: string;
  chain: string[];
}

/** Path relative to the package root, always with forward slashes (stable across OSes). */
function relativeToCore(filePath: string): string {
  return path.relative(coreRoot, filePath).split(path.sep).join('/');
}

function extractModuleSpecifiers(filePath: string, contentOverride?: string): string[] {
  const content = contentOverride ?? fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const specifiers: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        specifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        specifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isCallExpression(node)) {
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length > 0 &&
        ts.isStringLiteral(node.arguments[0]!)
      ) {
        specifiers.push(node.arguments[0]!.text);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

function resolveModulePath(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return null;
  }
  const dir = path.dirname(fromFile);
  const resolved = path.resolve(dir, specifier);

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }

  const candidates: string[] = [];
  if (resolved.endsWith('.js')) {
    candidates.push(resolved.slice(0, -3) + '.ts');
    candidates.push(resolved.slice(0, -3) + '.tsx');
    candidates.push(resolved.slice(0, -3) + '.d.ts');
  } else if (resolved.endsWith('.mjs')) {
    candidates.push(resolved.slice(0, -4) + '.mts');
    candidates.push(resolved.slice(0, -4) + '.ts');
  }
  candidates.push(resolved + '.ts');
  candidates.push(resolved + '.tsx');
  candidates.push(resolved + '.js');
  candidates.push(path.join(resolved, 'index.ts'));
  candidates.push(path.join(resolved, 'index.tsx'));
  candidates.push(path.join(resolved, 'index.js'));

  for (const cand of candidates) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }

  return null;
}

function traceDependencies(entryFilePath: string): {
  visitedFiles: string[];
  nodeImports: DependencyFinding[];
} {
  const visited = new Set<string>();
  const queue: { file: string; chain: string[] }[] = [
    { file: path.resolve(entryFilePath), chain: [path.basename(entryFilePath)] },
  ];
  const nodeImports: DependencyFinding[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.file)) {
      continue;
    }
    visited.add(current.file);

    const specifiers = extractModuleSpecifiers(current.file);
    for (const spec of specifiers) {
      const nextChain = [...current.chain, spec];
      if (spec.startsWith('node:') || nodeBuiltins.has(spec)) {
        nodeImports.push({
          file: relativeToCore(current.file),
          specifier: spec,
          chain: nextChain,
        });
      } else if (spec.startsWith('./') || spec.startsWith('../')) {
        const resolved = resolveModulePath(current.file, spec);
        if (resolved && !visited.has(resolved)) {
          queue.push({
            file: resolved,
            chain: [...current.chain, relativeToCore(resolved)],
          });
        }
      }
    }
  }

  return {
    visitedFiles: Array.from(visited).map(relativeToCore),
    nodeImports,
  };
}

describe('packages/core browser entry (FND-CORE-72)', () => {
  describe('package.json exports map', () => {
    it('declares browser entry in exports alongside import and types', () => {
      const raw = fs.readFileSync(packageJsonPath, 'utf8');
      const pkg = JSON.parse(raw) as {
        exports?: {
          '.'?: {
            browser?: string;
            import?: string;
            types?: string;
          };
        };
        main?: string;
        types?: string;
      };

      expect(pkg.exports).toBeDefined();
      expect(pkg.exports?.['.']).toBeDefined();
      expect(pkg.exports?.['.']?.browser).toBe('./src/index.browser.ts');
      expect(pkg.exports?.['.']?.import).toBe('./src/index.ts');
      expect(pkg.exports?.['.']?.types).toBe('./src/index.ts');
      expect(pkg.main).toBe('./src/index.ts');
      expect(pkg.types).toBe('./src/index.ts');
    });

    it('target browser entry file exists on disk', () => {
      expect(fs.existsSync(browserEntryPath)).toBe(true);
      const stat = fs.statSync(browserEntryPath);
      expect(stat.isFile()).toBe(true);
      expect(stat.size).toBeGreaterThan(0);
    });
  });

  describe('Criterion 1: static dependency graph traversal without node:* modules', () => {
    it('traverses all files reachable from index.browser.ts and finds zero node:* or Node builtin imports', () => {
      const { visitedFiles, nodeImports } = traceDependencies(browserEntryPath);

      expect(visitedFiles.length).toBeGreaterThan(0);
      expect(visitedFiles).toContain('src/index.browser.ts');
      expect(nodeImports).toEqual([]);
    });

    it('control check: regular src/index.ts reaches node:crypto through paging/identity', () => {
      const { nodeImports } = traceDependencies(mainEntryPath);

      expect(nodeImports.length).toBeGreaterThan(0);
      const hasCrypto = nodeImports.some(
        (finding) => finding.specifier === 'node:crypto' || finding.specifier === 'crypto',
      );
      expect(hasCrypto).toBe(true);
    });
  });

  describe('Required surface exports: identifier utilities, Result helpers, and ValidationError', () => {
    it('exports slugifyIdentifier as a callable function producing expected results', () => {
      expect(typeof browserEntry.slugifyIdentifier).toBe('function');

      const res = browserEntry.slugifyIdentifier('Товары');
      expect(browserEntry.isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('tovary');
      }

      const invalid = browserEntry.slugifyIdentifier(12345);
      expect(browserEntry.isErr(invalid)).toBe(true);
      if (!invalid.ok) {
        expect(invalid.error).toBeInstanceOf(browserEntry.ValidationError);
      }
    });

    it('exports uniqueIdentifier as a callable function avoiding collision', () => {
      expect(typeof browserEntry.uniqueIdentifier).toBe('function');

      const unique = browserEntry.uniqueIdentifier('sklad', ['sklad']);
      expect(unique).toBe('sklad_2');

      const notTaken = browserEntry.uniqueIdentifier('sklad', ['other']);
      expect(notTaken).toBe('sklad');
    });

    it('exports Result primitives and helper functions', () => {
      expect(typeof browserEntry.ok).toBe('function');
      expect(typeof browserEntry.err).toBe('function');
      expect(typeof browserEntry.isOk).toBe('function');
      expect(typeof browserEntry.isErr).toBe('function');
      expect(typeof browserEntry.map).toBe('function');
      expect(typeof browserEntry.mapErr).toBe('function');
      expect(typeof browserEntry.flatMap).toBe('function');
      expect(typeof browserEntry.unwrap).toBe('function');
      expect(typeof browserEntry.unwrapOr).toBe('function');

      const good = browserEntry.ok(100);
      const bad = browserEntry.err(new browserEntry.ValidationError({ field: 'name' }));

      expect(browserEntry.isOk(good)).toBe(true);
      expect(browserEntry.isErr(good)).toBe(false);
      expect(browserEntry.isOk(bad)).toBe(false);
      expect(browserEntry.isErr(bad)).toBe(true);

      expect(browserEntry.unwrap(good)).toBe(100);
      expect(browserEntry.unwrapOr(bad, 999)).toBe(999);
      expect(browserEntry.map(good, (n: number) => n * 2)).toEqual(browserEntry.ok(200));
      expect(() => browserEntry.unwrap(bad)).toThrow();
    });

    it('exports ValidationError constructor that produces Error instances with details', () => {
      expect(typeof browserEntry.ValidationError).toBe('function');

      const error = new browserEntry.ValidationError({ field: 'code', reason: 'invalid_value' });
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(browserEntry.ValidationError);
      expect(error.name).toBe('ValidationError');
      expect(error.details).toEqual({ field: 'code', reason: 'invalid_value' });
    });

    it('does not export server-only or crypto-dependent utilities', () => {
      const record = browserEntry as Record<string, unknown>;

      expect(record['createCursor']).toBeUndefined();
      expect(record['decodeCursor']).toBeUndefined();
      expect(record['encodeCursor']).toBeUndefined();
      expect(record['createHmac']).toBeUndefined();
      expect(record['timingSafeEqual']).toBeUndefined();
      expect(record['generateOneTimeSecret']).toBeUndefined();
      expect(record['verifyOneTimeSecret']).toBeUndefined();
      expect(record['generateTotpSecret']).toBeUndefined();
      expect(record['verifyTotpCode']).toBeUndefined();
    });
  });

  describe('Criterion 2: Acceptance Criteria Mutation Safeguards', () => {
    it('Safeguard 1: fails if a module importing node:crypto is added to browser entry', () => {
      const syntheticCode = `
        import { createHmac } from 'node:crypto';
        export const hash = (data: string) => createHmac('sha256', 'key').update(data).digest('hex');
      `;
      const specifiers = extractModuleSpecifiers('synthetic.ts', syntheticCode);
      const nodeImports = specifiers.filter((s) => s.startsWith('node:') || nodeBuiltins.has(s));

      expect(nodeImports).toContain('node:crypto');
      expect(nodeImports.length).toBeGreaterThan(0);

      const browserCheck = traceDependencies(browserEntryPath);
      expect(browserCheck.nodeImports).toEqual([]);
    });

    it('Safeguard 2: fails if slugifyIdentifier is removed from browser entry', () => {
      expect(browserEntry).toHaveProperty('slugifyIdentifier');
      expect(typeof browserEntry.slugifyIdentifier).toBe('function');

      const res = browserEntry.slugifyIdentifier('Тестовый Заголовок');
      expect(browserEntry.isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('testovyy_zagolovok');
      }
    });

    it('Safeguard 3: fails if uniqueIdentifier is removed from browser entry', () => {
      expect(browserEntry).toHaveProperty('uniqueIdentifier');
      expect(typeof browserEntry.uniqueIdentifier).toBe('function');

      const id = browserEntry.uniqueIdentifier('zakaz', ['zakaz', 'zakaz_2']);
      expect(id).toBe('zakaz_3');
    });

    it('Safeguard 4: fails if Result or ValidationError is removed from browser entry', () => {
      expect(browserEntry).toHaveProperty('ok');
      expect(browserEntry).toHaveProperty('err');
      expect(browserEntry).toHaveProperty('isOk');
      expect(browserEntry).toHaveProperty('isErr');
      expect(browserEntry).toHaveProperty('ValidationError');

      const okVal = browserEntry.ok(42);
      expect(browserEntry.isOk(okVal)).toBe(true);

      const errVal = browserEntry.err(new browserEntry.ValidationError({ field: 'id' }));
      expect(browserEntry.isErr(errVal)).toBe(true);
    });

    it('Safeguard 5: fails if crypto-dependent paging or secrets utilities leak into browser entry', () => {
      const forbiddenNames = [
        'encodeCursor',
        'decodeCursor',
        'createCursor',
        'createPagingCursor',
        'generateOneTimeSecret',
        'verifyOneTimeSecret',
        'generateTotpSecret',
        'verifyTotpCode',
        'createPasswordHash',
        'verifyPasswordHash',
      ];

      for (const name of forbiddenNames) {
        expect((browserEntry as Record<string, unknown>)[name]).toBeUndefined();
      }
    });
  });
});
