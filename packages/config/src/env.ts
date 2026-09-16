export type EnvKind = 'string' | 'number' | 'boolean' | 'url';

export interface EnvField {
  key: string;
  kind: EnvKind;
  required?: boolean;
}

export type EnvResult =
  | { ok: true; value: Record<string, string | number | boolean> }
  | { ok: false; errors: Array<{ key: string; reason: string }> };

const ALLOWED_URL_SCHEMES = new Set([
  'http:',
  'https:',
  'ws:',
  'wss:',
  'postgres:',
  'postgresql:',
  'redis:',
  'rediss:',
]);

function isValidUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (!ALLOWED_URL_SCHEMES.has(parsed.protocol)) {
      return false;
    }
    if (/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
      return parsed.host !== '' || parsed.pathname !== '';
    }
    return false;
  } catch {
    return false;
  }
}

export function readEnv(
  source: Record<string, string | undefined>,
  spec: readonly EnvField[],
): EnvResult {
  const value: Record<string, string | number | boolean> = {};
  const errors: Array<{ key: string; reason: string }> = [];
  const src = source ?? {};

  for (const field of spec) {
    const raw = Object.prototype.hasOwnProperty.call(src, field.key)
      ? src[field.key]
      : undefined;

    if (raw === undefined || raw === null || String(raw).trim() === '') {
      if (field.required === true) {
        errors.push({ key: field.key, reason: 'missing' });
      }
      continue;
    }

    switch (field.kind) {
      case 'string': {
        Object.defineProperty(value, field.key, {
          value: raw,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        break;
      }
      case 'number': {
        const trimmed = String(raw).trim();
        const num = Number(trimmed);
        if (!Number.isFinite(num)) {
          errors.push({ key: field.key, reason: 'not_a_number' });
          break;
        }
        Object.defineProperty(value, field.key, {
          value: num,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        break;
      }
      case 'boolean': {
        const normalized = String(raw).trim().toLowerCase();
        if (normalized === 'true') {
          Object.defineProperty(value, field.key, {
            value: true,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        } else if (normalized === 'false') {
          Object.defineProperty(value, field.key, {
            value: false,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        } else {
          errors.push({ key: field.key, reason: 'not_a_boolean' });
        }
        break;
      }
      case 'url': {
        const trimmed = String(raw).trim();
        if (!isValidUrl(trimmed)) {
          errors.push({ key: field.key, reason: 'invalid_url' });
          break;
        }
        Object.defineProperty(value, field.key, {
          value: trimmed,
          enumerable: true,
          writable: true,
          configurable: true,
        });
        break;
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value };
}
