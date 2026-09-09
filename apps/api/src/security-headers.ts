export interface SecurityHeaderOptions {
  /** Добавить Strict-Transport-Security. По умолчанию false: TLS терминируется на прокси. */
  readonly hsts?: boolean;
}

const HSTS_MAX_AGE_SECONDS = 15552000; // 180 days
const HSTS_VALUE = `max-age=${HSTS_MAX_AGE_SECONDS}; includeSubDomains`;

export function securityHeaders(options?: SecurityHeaderOptions): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'X-DNS-Prefetch-Control': 'off',
  };

  if (options?.hsts === true) {
    headers['Strict-Transport-Security'] = HSTS_VALUE;
  }

  return headers;
}
