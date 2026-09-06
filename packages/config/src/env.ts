export type EnvKind = 'string' | 'number' | 'boolean' | 'url';

export interface EnvField {
  key: string;
  kind: EnvKind;
  required?: boolean;
}

export type EnvResult =
  | { ok: true; value: Record<string, string | number | boolean> }
  | { ok: false; errors: Array<{ key: string; reason: string }> };

export function readEnv(
  _source: Record<string, string | undefined>,
  _spec: readonly EnvField[]
): EnvResult {
  throw new Error('не реализовано');
}
