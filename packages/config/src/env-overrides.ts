export interface ApplyEnvOverridesOptions {
  readonly prefix?: string;
  readonly delimiter?: string;
}

/**
 * Applies flat environment variable overrides onto a nested configuration object.
 */
export function applyEnvOverrides(
  base: Record<string, unknown>,
  env: Record<string, string | undefined>,
  opts?: ApplyEnvOverridesOptions,
): Record<string, unknown> {
  void base;
  void env;
  void opts;
  throw new Error('не реализовано');
}
