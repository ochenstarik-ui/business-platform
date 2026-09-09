import { err, ok, type Result, ValidationError } from '@krona/core';

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

// RFC 9110 token characters: 1*tchar
// tchar = "!" / "#" / "$" / "%" / "&" / "'" / "*" / "+" / "-" / "." / "^" / "_" / "`" / "|" / "~" / DIGIT / ALPHA
const PARAM_REGEX =
  /^([a-zA-Z0-9!#$%&'*+\-.^_`|~]+)\s*=\s*(?:"((?:[^"\\\r\n]|\\.)*)"|([a-zA-Z0-9!#$%&'*+\-.^_`|~]+))/;

/**
 * Validates that the Content-Type header specifies `application/json` (with optional parameters).
 * Returns `ok(undefined)` if valid, or a `ValidationError` with reason `unsupported_media_type`
 * for a 415 Unsupported Media Type response.
 */
export function requireJsonContentType(
  header: string | undefined,
): Result<void, ValidationError> {
  if (typeof header !== 'string') {
    return err(validation('content-type', 'unsupported_media_type'));
  }

  const trimmed = header.trim();
  if (trimmed === '') {
    return err(validation('content-type', 'unsupported_media_type'));
  }

  const semiIdx = trimmed.indexOf(';');
  const mediaType = (semiIdx === -1 ? trimmed : trimmed.slice(0, semiIdx))
    .trim()
    .toLowerCase();

  if (mediaType !== 'application/json') {
    return err(validation('content-type', 'unsupported_media_type'));
  }

  if (semiIdx !== -1) {
    let rest = trimmed.slice(semiIdx + 1).trimStart();
    if (rest === '') {
      return err(validation('content-type', 'unsupported_media_type'));
    }

    while (rest.length > 0) {
      const match = rest.match(PARAM_REGEX);
      if (!match) {
        return err(validation('content-type', 'unsupported_media_type'));
      }

      rest = rest.slice(match[0].length).trimStart();
      if (rest === '') {
        break;
      }

      if (!rest.startsWith(';')) {
        return err(validation('content-type', 'unsupported_media_type'));
      }

      rest = rest.slice(1).trimStart();
      if (rest === '') {
        return err(validation('content-type', 'unsupported_media_type'));
      }
    }
  }

  return ok(undefined);
}
