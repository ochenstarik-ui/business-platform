/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export interface DatabaseUrlParts {
  scheme: string;
  host: string;
  port: number;
  database: string;
  user?: string;
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}

const SUPPORTED_SCHEMES = new Set(['postgres', 'postgresql']);
const DEFAULT_PORT = 5432;

/**
 * Parses and validates a PostgreSQL connection URL into structured parts.
 * Never leaks credentials in the return value or ValidationError.
 */
export function parseDatabaseUrl(url: string): Result<DatabaseUrlParts, ValidationError> {
  try {
    if (typeof url !== 'string') {
      return err(new ValidationError({ field: 'url', reason: 'invalid_type' }));
    }

    const trimmed = url.trim();
    if (trimmed === '') {
      return err(new ValidationError({ field: 'url', reason: 'empty_url' }));
    }

    // Scheme validation: must have valid URI scheme format
    const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
    const rawScheme = schemeMatch?.[1];
    if (!rawScheme) {
      return err(new ValidationError({ field: 'url', reason: 'invalid_url' }));
    }

    const scheme = rawScheme.toLowerCase();
    if (!SUPPORTED_SCHEMES.has(scheme)) {
      return err(new ValidationError({ field: 'scheme', reason: 'invalid_scheme' }));
    }

    // Inspect authority before URL parsing to cleanly detect invalid/missing host or port
    const rest = trimmed.slice(schemeMatch[0].length);
    const authority = rest.split(/[/?#]/)[0] ?? '';
    const atIdx = authority.lastIndexOf('@');
    const hostPort = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;

    if (hostPort === '' || hostPort.startsWith(':')) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    let hostCandidate = hostPort;
    let portStr: string | undefined;

    if (hostPort.startsWith('[')) {
      const closeBracket = hostPort.indexOf(']');
      if (closeBracket === -1) {
        return err(new ValidationError({ field: 'host', reason: 'invalid_host' }));
      }
      hostCandidate = hostPort.slice(0, closeBracket + 1);
      const afterBracket = hostPort.slice(closeBracket + 1);
      if (afterBracket.length > 0) {
        if (!afterBracket.startsWith(':')) {
          return err(new ValidationError({ field: 'port', reason: 'invalid_port' }));
        }
        portStr = afterBracket.slice(1);
      }
    } else {
      const colonIdx = hostPort.indexOf(':');
      if (colonIdx >= 0) {
        hostCandidate = hostPort.slice(0, colonIdx);
        portStr = hostPort.slice(colonIdx + 1);
      }
    }

    if (!hostCandidate || hostCandidate.trim() === '') {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    if (portStr !== undefined) {
      if (portStr === '' || !/^\d+$/.test(portStr)) {
        return err(new ValidationError({ field: 'port', reason: 'invalid_port' }));
      }
      const portNum = Number(portStr);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return err(new ValidationError({ field: 'port', reason: 'invalid_port' }));
      }
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return err(new ValidationError({ field: 'url', reason: 'invalid_url' }));
    }

    // Host validation
    const host = parsed.hostname;
    if (!host || host.trim() === '') {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    // Port validation: default 5432, or explicitly parsed integer
    const port = portStr !== undefined ? Number(portStr) : DEFAULT_PORT;

    // Database validation: pathname after '/' must be non-empty and single segment
    const pathname = parsed.pathname;
    if (!pathname || pathname === '/' || pathname === '') {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    // Strip leading and trailing slashes
    const rawDb = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
    if (rawDb === '') {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    if (rawDb.includes('/')) {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    let database: string;
    try {
      database = decodeURIComponent(rawDb);
    } catch {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    if (!database || database.trim() === '') {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    if (database.includes('/')) {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    // User extraction (optional, never include password)
    let user: string | undefined;
    if (parsed.username !== '') {
      try {
        user = decodeURIComponent(parsed.username);
      } catch {
        return err(new ValidationError({ field: 'user', reason: 'invalid_user' }));
      }
    }

    // Query parameters extraction (secrets excluded)
    const params: Record<string, string> = {};
    for (const [key, value] of parsed.searchParams.entries()) {
      if (!key) {
        continue;
      }
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'password' || lowerKey === 'pass' || lowerKey === 'pwd') {
        continue;
      }
      params[key] = value;
    }

    const parts: DatabaseUrlParts = {
      scheme,
      host,
      port,
      database,
      ...(user !== undefined ? { user } : {}),
      params,
    };

    return ok(parts);
  } catch {
    return err(new ValidationError({ field: 'url', reason: 'invalid_url' }));
  }
}

