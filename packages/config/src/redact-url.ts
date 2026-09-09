const DEFAULT_MASK = '[REDACTED]';

const SECRET_QUERY_KEYS = new Set(['password', 'pass', 'pwd']);

function redactQueryParams(queryString: string, mask: string): string {
  let modified = false;
  const pairs = queryString.split('&');
  const newPairs = pairs.map((pair) => {
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
    let lowerKey = rawKey.toLowerCase();
    try {
      lowerKey = decodeURIComponent(rawKey.replace(/\+/g, ' ')).toLowerCase();
    } catch {
      // Fallback to un-decoded lowercase key
    }

    if (SECRET_QUERY_KEYS.has(lowerKey)) {
      modified = true;
      return `${rawKey}=${mask}`;
    }
    return pair;
  });

  return modified ? newPairs.join('&') : queryString;
}

/**
 * Masks userinfo passwords and sensitive query parameters (password, pass, pwd)
 * in URL strings for safe logging.
 *
 * Requirements:
 * 1. Passwords in userinfo are masked, structure preserved:
 *    postgres://user:secret@host:5432/db -> postgres://user:[REDACTED]@host:5432/db
 * 2. Userinfo without username:
 *    redis://:secret@host:6379/0 -> redis://:[REDACTED]@host:6379/0
 * 3. Query parameters for password (password, pass, pwd case-insensitively) get mask value.
 * 4. URLs without passwords are returned untouched (idempotency).
 * 5. Custom mask is respected (e.g. redactUrl(url, '***')).
 * 6. Non-URL/unrecognized inputs are returned as-is without throwing.
 * 7. Secret does not remain anywhere in the output.
 * 8. Pure and deterministic function without side-effects or throws.
 */
export function redactUrl(url: string, mask = DEFAULT_MASK): string {
  if (typeof url !== 'string' || url === '') {
    return url;
  }

  // Reject non-URL inputs gracefully without throwing
  try {
    new URL(url);
  } catch {
    return url;
  }

  try {
    let result = url;

    // 1. Mask password in userinfo (hierarchical URLs with scheme://)
    const doubleSlashIdx = result.indexOf('://');
    if (doubleSlashIdx !== -1) {
      const authorityStart = doubleSlashIdx + 3;
      let authorityEnd = result.length;
      for (let i = authorityStart; i < result.length; i++) {
        const c = result[i];
        if (c === '/' || c === '?' || c === '#') {
          authorityEnd = i;
          break;
        }
      }

      const authority = result.slice(authorityStart, authorityEnd);
      const atIdx = authority.lastIndexOf('@');
      if (atIdx !== -1) {
        const userInfo = authority.slice(0, atIdx);
        const hostPort = authority.slice(atIdx + 1);
        const colonIdx = userInfo.indexOf(':');
        if (colonIdx !== -1) {
          const username = userInfo.slice(0, colonIdx);
          const newAuthority = `${username}:${mask}@${hostPort}`;
          result = result.slice(0, authorityStart) + newAuthority + result.slice(authorityEnd);
        }
      }
    }

    // 2. Mask query parameters (handling both standard ?query and fragment ?query)
    let processed = '';
    let remainder = result;

    while (true) {
      const qIdx = remainder.indexOf('?');
      if (qIdx === -1) {
        processed += remainder;
        break;
      }

      processed += remainder.slice(0, qIdx + 1);
      const rest = remainder.slice(qIdx + 1);

      let endIdx = rest.length;
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === '#' || rest[i] === '?') {
          endIdx = i;
          break;
        }
      }

      const queryPart = rest.slice(0, endIdx);
      processed += redactQueryParams(queryPart, mask);
      remainder = rest.slice(endIdx);
    }

    return processed;
  } catch {
    return url;
  }
}

