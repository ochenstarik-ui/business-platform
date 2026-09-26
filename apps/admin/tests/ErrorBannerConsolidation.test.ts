import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE_ROOT = join(process.cwd(), 'apps/admin/src');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function definitions(pattern: RegExp): string[] {
  return sourceFiles(SOURCE_ROOT).flatMap((path) => {
    const source = readFileSync(path, 'utf8');
    const repoPath = relative(process.cwd(), path).split(sep).join('/');
    return pattern.test(source) ? [repoPath] : [];
  });
}

describe('shared ErrorBanner source guard', () => {
  it('keeps the component and its style in exactly one source file', () => {
    const componentFiles = definitions(/(?:export\s+)?function\s+ErrorBanner\s*\(/);
    const styleFiles = definitions(/\bconst\s+ERROR_BANNER_STYLE\b/);

    expect(componentFiles, `ErrorBanner definitions: ${componentFiles.join(', ')}`).toEqual([
      'apps/admin/src/errors/ErrorBanner.tsx',
    ]);
    expect(styleFiles, `ERROR_BANNER_STYLE definitions: ${styleFiles.join(', ')}`).toEqual([
      'apps/admin/src/errors/ErrorBanner.tsx',
    ]);
  });
});
