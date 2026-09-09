import { err, ok, type Result, ValidationError } from '@krona/core';

// eslint-disable-next-line no-control-regex
const INVALID_CLIENT_PATTERN = /[,\s\u0000-\u001F]/;

export function parseForwardedFor(
  header: string | string[] | undefined,
): Result<string, ValidationError> {
  let raw: unknown;
  if (Array.isArray(header)) {
    raw = header[0];
  } else {
    raw = header;
  }

  if (typeof raw !== 'string' || raw.trim() === '') {
    return err(new ValidationError({ field: 'x-forwarded-for', reason: 'missing' }));
  }

  const parts = raw.split(',');
  let client: string | undefined;

  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed !== '') {
      client = trimmed;
      break;
    }
  }

  if (client === undefined) {
    return err(new ValidationError({ field: 'x-forwarded-for', reason: 'missing' }));
  }

  if (INVALID_CLIENT_PATTERN.test(client)) {
    return err(new ValidationError({ field: 'x-forwarded-for', reason: 'invalid_client' }));
  }

  return ok(client);
}
