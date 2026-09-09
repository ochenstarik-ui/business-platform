/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

/**
 * Validates whether the given string is a strictly valid origin:
 * scheme://host[:port] without trailing slash, path, query, or fragment.
 * Uses WHATWG URL parser and checks origin === parsed.origin.
 */
function isValidOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.origin !== 'null' && origin === parsed.origin;
  } catch {
    return false;
  }
}

/**
 * Parses a comma-separated list of allowed CORS origins.
 *
 * Requirements:
 * 1. undefined / empty string / whitespace-only -> ok([])
 * 2. '*' -> ok(['*']) (wildcard)
 * 3. 'https://a.example.com,https://b.example.com:8443' -> ok(['https://a.example.com', 'https://b.example.com:8443'])
 *    (trims whitespace, deduplicates while preserving insertion order)
 * 4. Each origin must be strictly scheme://host[:port] without path/query/fragment/trailing slash.
 *    Verified by new URL(o) and o === u.origin; otherwise err(ValidationError { field: 'cors', reason: 'invalid_origin' })
 * 5. '*' together with concrete origins -> err(ValidationError { field: 'cors', reason: 'wildcard_conflict' })
 * 6. Empty segments ('a,,b') are ignored.
 * 7. Error details contain only { field: 'cors', reason } without reflecting raw inputs. Never throws.
 */
export function parseCorsOrigins(raw: string | undefined): Result<string[], ValidationError> {
  try {
    if (raw === undefined || raw === null) {
      return ok([]);
    }

    if (typeof raw !== 'string') {
      return err(new ValidationError({ field: 'cors', reason: 'invalid_origin' }));
    }

    const trimmedRaw = raw.trim();
    if (trimmedRaw === '') {
      return ok([]);
    }

    const rawSegments = raw.split(',');
    const segments: string[] = [];

    for (const segment of rawSegments) {
      const trimmed = segment.trim();
      if (trimmed !== '') {
        segments.push(trimmed);
      }
    }

    if (segments.length === 0) {
      return ok([]);
    }

    const hasWildcard = segments.some((s) => s === '*');
    const hasConcrete = segments.some((s) => s !== '*');

    if (hasWildcard && hasConcrete) {
      return err(new ValidationError({ field: 'cors', reason: 'wildcard_conflict' }));
    }

    if (hasWildcard) {
      return ok(['*']);
    }

    const result: string[] = [];
    const seen = new Set<string>();

    for (const origin of segments) {
      if (!isValidOrigin(origin)) {
        return err(new ValidationError({ field: 'cors', reason: 'invalid_origin' }));
      }

      if (!seen.has(origin)) {
        seen.add(origin);
        result.push(origin);
      }
    }

    return ok(result);
  } catch {
    return err(new ValidationError({ field: 'cors', reason: 'invalid_origin' }));
  }
}
