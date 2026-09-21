import { promises as fs } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isEntryModule } from '@krona/core';

/** Exact roots of built-in HTTP routes (single source of truth for Caddy sync). */
export const BUILTIN_ROUTE_ROOTS = [
  '/health',
  '/ready',
  '/dashboard',
  '/context',
  '/sessions',
  '/contacts',
  '/companies',
  '/invites',
  '/members',
  '/roles',
  '/orders',
  '/history',
  '/entity-records',
  '/entity-types',
  '/field-definitions',
  '/module-settings',
  '/modules',
  '/mfa',
  '/api/v1',
] as const;

export type BuiltinRouteRoot = (typeof BUILTIN_ROUTE_ROOTS)[number];

export interface CaddyfileVerificationResult {
  readonly valid: boolean;
  readonly missing: readonly string[];
}

export interface CaddyfileSyncResult {
  readonly changed: boolean;
  readonly content: string;
}

export function buildCaddyApiPaths(
  roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): readonly string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    const cleanRoot = root.trim().replace(/\/+$/, '') || '/';
    if (!seen.has(cleanRoot)) {
      seen.add(cleanRoot);
      paths.push(cleanRoot);
    }
    const wildcard = `${cleanRoot}/*`;
    if (!seen.has(wildcard)) {
      seen.add(wildcard);
      paths.push(wildcard);
    }
  }
  return Object.freeze(paths);
}

export function buildCaddyApiPathDirective(
  roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): string {
  const paths = buildCaddyApiPaths(roots);
  return `@api path ${paths.join(' ')}`;
}

export function renderCaddyfile(
  roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): string {
  const directive = buildCaddyApiPathDirective(roots);
  return `{\n\tauto_https off\n}\n\n(krona_app) {\n\t${directive}\n\thandle @api {\n\t\treverse_proxy api:3000\n\t}\n\n\thandle {\n\t\troot * /srv\n\t\ttry_files {path} /index.html\n\t\tfile_server\n\t}\n}\n\n:80 {\n\timport krona_app\n}\n\n:443 {\n\ttls internal\n\timport krona_app\n}\n`;
}

export async function syncCaddyfile(
  filePath?: string,
  roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): Promise<CaddyfileSyncResult> {
  const targetPath =
    filePath ?? fileURLToPath(new URL('../Caddyfile', import.meta.url));

  const newContent = renderCaddyfile(roots);
  let existingContent: string | undefined;
  try {
    existingContent = await fs.readFile(targetPath, 'utf8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }

  if (existingContent === newContent) {
    return { changed: false, content: newContent };
  }

  await fs.writeFile(targetPath, newContent, 'utf8');
  return { changed: true, content: newContent };
}

export function verifyCaddyfileRoutes(
  caddyfileContent: string,
  roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): CaddyfileVerificationResult {
  const match = /@api\s+path\s+([^\r\n]+)/.exec(caddyfileContent);
  const configuredTokens = new Set<string>();
  if (match) {
    const parts = match[1]!.trim().split(/\s+/);
    for (const part of parts) {
      if (part.length > 0) {
        configuredTokens.add(part);
      }
    }
  }

  const missing: string[] = [];
  for (const root of roots) {
    const cleanRoot = root.trim().replace(/\/+$/, '') || '/';
    const wildcard = `${cleanRoot}/*`;
    if (!configuredTokens.has(cleanRoot)) {
      missing.push(cleanRoot);
    }
    if (!configuredTokens.has(wildcard)) {
      missing.push(wildcard);
    }
  }

  return {
    valid: missing.length === 0,
    missing: Object.freeze(missing),
  };
}

if (isEntryModule(import.meta.url, process.argv)) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const targetPath = args.find((a) => !a.startsWith('--'));
  const resolvedPath =
    targetPath ?? fileURLToPath(new URL('../Caddyfile', import.meta.url));

  if (checkOnly) {
    fs.readFile(resolvedPath, 'utf8')
      .then((current) => {
        const result = verifyCaddyfileRoutes(current, BUILTIN_ROUTE_ROOTS);
        if (!result.valid) {
          console.error(
            JSON.stringify({
              level: 'error',
              message: 'caddyfile_out_of_sync',
              missing: result.missing,
            }),
          );
          process.exit(1);
        }
        console.log(
          JSON.stringify({ level: 'info', message: 'caddyfile_in_sync' }),
        );
        process.exit(0);
      })
      .catch((err: unknown) => {
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'caddyfile_check_failed',
            error: err instanceof Error ? err.message : String(err),
          }),
        );
        process.exit(1);
      });
  } else {
    syncCaddyfile(resolvedPath, BUILTIN_ROUTE_ROOTS)
      .then(({ changed }) => {
        console.log(
          JSON.stringify({
            level: 'info',
            message: changed
              ? 'caddyfile_updated'
              : 'caddyfile_already_up_to_date',
            path: resolvedPath,
          }),
        );
        process.exit(0);
      })
      .catch((err: unknown) => {
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'caddyfile_sync_failed',
            error: err instanceof Error ? err.message : String(err),
          }),
        );
        process.exit(1);
      });
  }
}
