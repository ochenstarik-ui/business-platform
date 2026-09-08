export interface RedactOptions {
  keys?: readonly string[];
  mask?: string;
}

export function redactSecrets<T extends Record<string, unknown>>(
  input: T,
  opts?: RedactOptions,
): T {
  void input;
  void opts;
  throw new Error('не реализовано');
}
