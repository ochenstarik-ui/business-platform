export type EnvKind = 'string' | 'number' | 'boolean' | 'url';

export interface EnvField {
  key: string;
  kind: EnvKind;
  required?: boolean;
}

export type EnvResult =
  | { ok: true; value: Record<string, string | number | boolean> }
  | { ok: false; errors: Array<{ key: string; reason: string }> };

function isValidUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
      return parsed.host !== '' || parsed.pathname !== '';
    }
    return ['mailto:', 'tel:', 'urn:'].includes(parsed.protocol) && parsed.pathname !== '';
  } catch {
    return false;
  }
}

export function readEnv(
  _source: Record<string, string | undefined>,
  _spec: readonly EnvField[],
): EnvResult {
  throw new Error('не реализовано');
}
