import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import {
  buildCaddyApiPaths,
  buildCaddyApiPathDirective,
  renderCaddyfile,
  verifyCaddyfileRoutes,
} from '../src/caddy.js';
import { BUILTIN_ROUTE_ROOTS, isBuiltinRoute } from '../src/server.js';

const apiDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const caddyfilePath = resolve(apiDirectory, 'Caddyfile');

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function escapeRegex(s: string): string {
  return s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

function parseCaddyApiPaths(caddyContent: string): string[] {
  const match = caddyContent.match(/@api\s+path\s+([^\n\r]+)/);
  if (!match || !match[1]) {
    return [];
  }
  return match[1].trim().split(/\s+/);
}

function findHardcodedRouteLists(dir: string, roots: readonly string[]): { file: string; paths: string[] }[] {
  const rootSet = new Set(roots);
  const results: { file: string; paths: string[] }[] = [];

  function scan(currentDir: string) {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = resolve(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'dist') {
          scan(fullPath);
        }
      } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
        const normalizedRel = toPosixPath(relative(apiDirectory, fullPath));
        // The only allowed definition of the route roots array is in src/caddy.ts
        if (normalizedRel === 'src/caddy.ts') {
          continue;
        }
        const sourceCode = readFileSync(fullPath, 'utf8');
        const sourceFile = ts.createSourceFile(fullPath, sourceCode, ts.ScriptTarget.Latest, true);

        function visit(node: ts.Node) {
          if (ts.isArrayLiteralExpression(node)) {
            const matches: string[] = [];
            for (const el of node.elements) {
              if (ts.isStringLiteral(el) && rootSet.has(el.text)) {
                matches.push(el.text);
              }
            }
            if (matches.length >= 3) {
              results.push({ file: normalizedRel, paths: matches });
            }
          }
          ts.forEachChild(node, visit);
        }
        visit(sourceFile);
      }
    }
  }

  scan(dir);
  return results;
}

describe('FND-API-82: Single source of truth for builtin route roots and proxy sync', () => {
  it('К1. Источник один: в пакете apps/api нет второго рукописного списка корней маршрутов', () => {
    const duplicateLists = findHardcodedRouteLists(apiDirectory, BUILTIN_ROUTE_ROOTS);
    expect(
      duplicateLists,
      `Found duplicate hardcoded route root lists: ${JSON.stringify(duplicateLists)}`,
    ).toEqual([]);
  });

  it('К1 (мутация): выявление второго рукописного списка корней в AST', () => {
    const snippet = `
      const myCustomPrefixes = [
        '/sessions',
        '/contacts',
        '/companies',
        '/orders',
      ];
    `;
    const sourceFile = ts.createSourceFile('test-snippet.ts', snippet, ts.ScriptTarget.Latest, true);
    const matches: string[] = [];
    const rootSet = new Set(BUILTIN_ROUTE_ROOTS);

    function visit(node: ts.Node) {
      if (ts.isArrayLiteralExpression(node)) {
        for (const el of node.elements) {
          if (ts.isStringLiteral(el) && rootSet.has(el.text)) {
            matches.push(el.text);
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sourceFile);

    expect(matches.length).toBeGreaterThanOrEqual(3);
    expect(matches).toContain('/sessions');
    expect(matches).toContain('/contacts');
  });

  it('К2. Прокси покрывает всё: каждый корень из BUILTIN_ROUTE_ROOTS имеет точный путь и путь/*', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const apiPaths = parseCaddyApiPaths(caddyContent);

    expect(BUILTIN_ROUTE_ROOTS.length, 'BUILTIN_ROUTE_ROOTS must have all expected roots').toBeGreaterThanOrEqual(19);

    for (const root of BUILTIN_ROUTE_ROOTS) {
      expect(apiPaths, `Caddy @api path must include exact path '${root}'`).toContain(root);
      expect(apiPaths, `Caddy @api path must include wildcard path '${root}/*'`).toContain(`${root}/*`);
    }

    const verification = verifyCaddyfileRoutes(caddyContent, BUILTIN_ROUTE_ROOTS);
    expect(verification.valid, `Caddyfile verification must be valid: missing ${verification.missing.join(', ')}`).toBe(true);
    expect(verification.missing).toEqual([]);
  });

  it('К3. Пропажа ловится: удаление любого корня делает проверку красной и называет пропавший', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');

    for (const root of BUILTIN_ROUTE_ROOTS) {
      const corrupted = caddyContent.replace(
        new RegExp(`(?:\\s+${escapeRegex(root)}\\/\\*|\\s+${escapeRegex(root)})(?=[\\s\\n]|$)`, 'g'),
        '',
      );
      const result = verifyCaddyfileRoutes(corrupted, BUILTIN_ROUTE_ROOTS);
      expect(result.valid, `Corrupted Caddyfile missing '${root}' must be detected as invalid`).toBe(false);
      expect(result.missing, `Missing list must contain '${root}'`).toContain(root);
    }
  });

  it('Порча (а): удаление /roles из настройки прокси роняет проверку и называет /roles', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const withoutRoles = caddyContent.replace(
      new RegExp(`(?:\\s+\\/roles\\/\\*|\\s+\\/roles)(?=[\\s\\n]|$)`, 'g'),
      '',
    );
    const result = verifyCaddyfileRoutes(withoutRoles, BUILTIN_ROUTE_ROOTS);
    expect(result.valid).toBe(false);
    expect(result.missing).toContain('/roles');
  });

  it('Порча (б): удаление /mfa из настройки прокси роняет проверку и называет /mfa', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const withoutMfa = caddyContent.replace(
      new RegExp(`(?:\\s+\\/mfa\\/\\*|\\s+\\/mfa)(?=[\\s\\n]|$)`, 'g'),
      '',
    );
    const result = verifyCaddyfileRoutes(withoutMfa, BUILTIN_ROUTE_ROOTS);
    expect(result.valid).toBe(false);
    expect(result.missing).toContain('/mfa');
  });

  it('К4. Второй фактор доступен: /mfa и /mfa/* присутствуют в Caddyfile и в BUILTIN_ROUTE_ROOTS', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const apiPaths = parseCaddyApiPaths(caddyContent);

    expect(BUILTIN_ROUTE_ROOTS).toContain('/mfa');
    expect(apiPaths).toContain('/mfa');
    expect(apiPaths).toContain('/mfa/*');

    expect(isBuiltinRoute('/mfa')).toBe(true);
    expect(isBuiltinRoute('/mfa/enrollment')).toBe(true);
    expect(isBuiltinRoute('/mfa/verify')).toBe(true);
  });

  it('renderCaddyfile производит идентичное хранилищу содержимое Caddyfile', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const rendered = renderCaddyfile(BUILTIN_ROUTE_ROOTS);
    expect(caddyContent.trim()).toBe(rendered.trim());
  });

  it('buildCaddyApiPaths и buildCaddyApiPathDirective содержат все корни и маски', () => {
    const paths = buildCaddyApiPaths(BUILTIN_ROUTE_ROOTS);
    expect(paths.length).toBe(BUILTIN_ROUTE_ROOTS.length * 2);

    const directive = buildCaddyApiPathDirective(BUILTIN_ROUTE_ROOTS);
    expect(directive.startsWith('@api path ')).toBe(true);
    for (const root of BUILTIN_ROUTE_ROOTS) {
      expect(directive).toContain(root);
      expect(directive).toContain(`${root}/*`);
    }
  });
});
