import type { IncomingMessage } from 'node:http';
import { parseForwardedFor } from './forwarded-for.js';

export const TRUSTED_PROXY_IPS_ENV = 'TRUSTED_PROXY_IPS';

export function parseTrustedProxies(raw: unknown): ReadonlySet<string> {
  if (typeof raw !== 'string') {
    return new Set<string>();
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    return new Set<string>();
  }
  const result = new Set<string>();
  for (const part of trimmed.split(',')) {
    const item = part.trim();
    if (item !== '') {
      result.add(item);
    }
  }
  result.delete('');
  return result;
}

export function trustedProxiesFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): ReadonlySet<string> {
  return parseTrustedProxies(env[TRUSTED_PROXY_IPS_ENV]);
}

export function resolveSourceAddress(
  connectionAddress: string | undefined,
  forwardedHeader: unknown,
  trustedProxies: ReadonlySet<string>,
): string {
  if (connectionAddress === undefined || connectionAddress === '') {
    return 'unknown';
  }

  if (!trustedProxies.has(connectionAddress)) {
    return connectionAddress;
  }

  if (typeof forwardedHeader !== 'string') {
    return connectionAddress;
  }

  const result = parseForwardedFor(forwardedHeader, trustedProxies);
  return result.ok ? result.value : connectionAddress;
}

export function sourceAddress(
  request: IncomingMessage,
  trustedProxies?: ReadonlySet<string>,
): string {
  const proxies = trustedProxies ?? parseTrustedProxies(process.env[TRUSTED_PROXY_IPS_ENV]);
  return resolveSourceAddress(
    request.socket?.remoteAddress,
    request.headers['x-forwarded-for'],
    proxies,
  );
}
