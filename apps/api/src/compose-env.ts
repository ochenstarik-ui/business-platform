import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export { DomainRequiredError } from './server.js';

export const REQUIRED_START_API_ENV_VARS = [
  'DATABASE_URL',
  'SESSION_SIGNING_SECRET',
  'CONTACT_CURSOR_SECRET',
  'COMPANY_CURSOR_SECRET',
  'DASHBOARD_CURSOR_SECRET',
  'ORDER_CURSOR_SECRET',
  'HISTORY_CURSOR_SECRET',
  'MFA_SECRET_ENCRYPTION_KEY',
  'AUTH_RATE_LIMIT_SECRET',
] as const;

export type RequiredStartApiEnvVar = (typeof REQUIRED_START_API_ENV_VARS)[number];

export class ComposeEnvironmentError extends Error {
  readonly missingVariables: readonly string[];

  public constructor(missingVariables: readonly string[]) {
    super(
      `Missing required environment variables in api service compose: ${missingVariables.join(', ')}`,
    );
    this.name = 'ComposeEnvironmentError';
    this.missingVariables = missingVariables;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function extractApiEnvironmentVariables(
  composeYamlContent: string,
): readonly string[] {
  const lines = composeYamlContent.split(/\r?\n/);
  const vars: string[] = [];
  let inServices = false;
  let inApi = false;
  let inEnvironment = false;
  let envIndent = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }

    const matchIndent = line.match(/^(\s*)/);
    const indent = matchIndent !== null && matchIndent[1] !== undefined ? matchIndent[1].length : 0;

    if (!inServices) {
      if (trimmed === 'services:') {
        inServices = true;
      }
      continue;
    }

    if (indent === 0 && trimmed.endsWith(':') && trimmed !== 'services:') {
      inServices = false;
      inApi = false;
      inEnvironment = false;
      continue;
    }

    if (!inApi) {
      if (trimmed === 'api:') {
        inApi = true;
      }
      continue;
    }

    if (!inEnvironment) {
      if (indent <= 2 && trimmed.endsWith(':') && trimmed !== 'api:') {
        inApi = false;
        continue;
      }
      if (trimmed === 'environment:') {
        inEnvironment = true;
        envIndent = indent;
      }
      continue;
    }

    if (indent < envIndent || (indent === envIndent && !trimmed.startsWith('-'))) {
      inEnvironment = false;
      if (indent <= 2 && trimmed.endsWith(':')) {
        inApi = false;
      }
      continue;
    }

    const mapMatch = line.match(/^\s*["']?([A-Za-z0-9_]+)["']?\s*:/);
    if (mapMatch !== null && mapMatch[1] !== undefined) {
      vars.push(mapMatch[1]);
      continue;
    }
    const seqMatch = line.match(/^\s*-\s*["']?([A-Za-z0-9_]+)/);
    if (seqMatch !== null && seqMatch[1] !== undefined) {
      vars.push(seqMatch[1]);
      continue;
    }
  }

  return Object.freeze(vars);
}

function resolveDefaultComposePath(): string {
  const currentDir = fileURLToPath(new URL('.', import.meta.url));
  const candidate = resolve(currentDir, '..', 'docker-compose.yml');
  if (existsSync(candidate)) {
    return candidate;
  }
  const rootCandidate = resolve(process.cwd(), 'apps', 'api', 'docker-compose.yml');
  if (existsSync(rootCandidate)) {
    return rootCandidate;
  }
  return candidate;
}

export function verifyComposeEnvironment(
  composeYamlContent?: string,
): readonly string[] {
  let content = composeYamlContent;
  if (content === undefined) {
    const composePath = resolveDefaultComposePath();
    if (!existsSync(composePath)) {
      throw new Error(`docker-compose.yml not found at ${composePath}`);
    }
    content = readFileSync(composePath, 'utf8');
  }

  const present = extractApiEnvironmentVariables(content);
  const presentSet = new Set(present);
  const missing = REQUIRED_START_API_ENV_VARS.filter((v) => !presentSet.has(v));

  if (missing.length > 0) {
    throw new ComposeEnvironmentError(missing);
  }

  return present;
}
