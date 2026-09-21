import { BUILTIN_ROUTE_ROOTS } from './server.js';

export interface CaddyfileVerificationResult {
  readonly valid: boolean;
  readonly missing: readonly string[];
}

export interface CaddyfileSyncResult {
  readonly changed: boolean;
  readonly content: string;
}

export function buildCaddyApiPaths(_roots: readonly string[] = BUILTIN_ROUTE_ROOTS): readonly string[] {
  throw new Error('не реализовано');
}

export function buildCaddyApiPathDirective(_roots: readonly string[] = BUILTIN_ROUTE_ROOTS): string {
  throw new Error('не реализовано');
}

export function renderCaddyfile(_roots: readonly string[] = BUILTIN_ROUTE_ROOTS): string {
  throw new Error('не реализовано');
}

export async function syncCaddyfile(_filePath?: string): Promise<CaddyfileSyncResult> {
  throw new Error('не реализовано');
}

export function verifyCaddyfileRoutes(
  _caddyfileContent: string,
  _roots: readonly string[] = BUILTIN_ROUTE_ROOTS,
): CaddyfileVerificationResult {
  throw new Error('не реализовано');
}
