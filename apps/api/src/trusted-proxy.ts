import type { IncomingMessage } from 'node:http';

export const TRUSTED_PROXY_IPS_ENV = 'TRUSTED_PROXY_IPS';

export function parseTrustedProxies(raw: unknown): ReadonlySet<string> {
  void raw;
  throw new Error('не реализовано');
}

export function trustedProxiesFromEnvironment(
  env?: NodeJS.ProcessEnv,
): ReadonlySet<string> {
  void env;
  throw new Error('не реализовано');
}

export function sourceAddress(
  request: IncomingMessage,
  trustedProxies?: ReadonlySet<string>,
): string {
  void request;
  void trustedProxies;
  throw new Error('не реализовано');
}
