export interface SecurityHeaderOptions {
  /** Добавить Strict-Transport-Security. По умолчанию false: TLS терминируется на прокси. */
  readonly hsts?: boolean;
}

export function securityHeaders(_options?: SecurityHeaderOptions): Record<string, string> {
  throw new Error('не реализовано');
}
