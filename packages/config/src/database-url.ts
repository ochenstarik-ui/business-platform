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

    const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/(.*)$/s);
    if (!schemeMatch) {
      return err(new ValidationError({ field: 'url', reason: 'invalid_url' }));
    }

    const rawScheme = schemeMatch[1]!;
    const scheme = rawScheme.toLowerCase();
    if (!SUPPORTED_SCHEMES.has(scheme)) {
      return err(new ValidationError({ field: 'scheme', reason: 'invalid_scheme' }));
    }

    const afterScheme = schemeMatch[2]!;

    const firstSlashIdx = afterScheme.indexOf('/');
    if (firstSlashIdx === -1) {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    const authority = afterScheme.slice(0, firstSlashIdx);
    const pathAndRest = afterScheme.slice(firstSlashIdx + 1);

    const lastAtIdx = authority.lastIndexOf('@');
    const hostPort = lastAtIdx >= 0 ? authority.slice(lastAtIdx + 1) : authority;
    const userInfo = lastAtIdx >= 0 ? authority.slice(0, lastAtIdx) : undefined;

    if (hostPort === '' || hostPort.startsWith(':')) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    let user: string | undefined;
    if (userInfo !== undefined) {
      const colonIdx = userInfo.indexOf(':');
      const rawUser = colonIdx >= 0 ? userInfo.slice(0, colonIdx) : userInfo;
      if (rawUser !== '') {
        try {
          user = decodeURIComponent(rawUser);
        } catch {
          return err(new ValidationError({ field: 'user', reason: 'invalid_user' }));
        }
      }
    }

    let hostCandidate: string;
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
      } else {
        hostCandidate = hostPort;
      }
    }

    if (!hostCandidate || hostCandidate.trim() === '' || /\s/.test(hostCandidate)) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    const host = hostCandidate;

    let port = DEFAULT_PORT;
    if (portStr !== undefined) {
      if (portStr === '' || !/^\d+$/.test(portStr)) {
        return err(new ValidationError({ field: 'port', reason: 'invalid_port' }));
      }
      const portNum = Number(portStr);
      if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
        return err(new ValidationError({ field: 'port', reason: 'invalid_port' }));
      }
      port = portNum;
    }

    const questionIdx = pathAndRest.indexOf('?');
    let rawPath = questionIdx >= 0 ? pathAndRest.slice(0, questionIdx) : pathAndRest;
    let rawQuery = questionIdx >= 0 ? pathAndRest.slice(questionIdx + 1) : undefined;

    if (rawQuery !== undefined) {
      const hashIdx = rawQuery.indexOf('#');
      if (hashIdx >= 0) {
        rawQuery = rawQuery.slice(0, hashIdx);
      }
    } else {
      const hashIdx = rawPath.indexOf('#');
      if (hashIdx >= 0) {
        rawPath = rawPath.slice(0, hashIdx);
      }
    }

    const trimmedPath = rawPath.replace(/^\/+/, '').replace(/\/+$/, '');
    if (trimmedPath === '') {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    if (trimmedPath.includes('/')) {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    let database: string;
    try {
      database = decodeURIComponent(trimmedPath);
    } catch {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    if (!database || database.trim() === '') {
      return err(new ValidationError({ field: 'database', reason: 'missing_database' }));
    }

    if (database.includes('/')) {
      return err(new ValidationError({ field: 'database', reason: 'invalid_database' }));
    }

    const params: Record<string, string> = {};
    if (rawQuery !== undefined && rawQuery !== '') {
      try {
        decodeURIComponent(rawQuery.replace(/\+/g, ' '));
      } catch {
        return err(new ValidationError({ field: 'params', reason: 'invalid_query' }));
      }

      const pairs = rawQuery.split('&');
      for (const pair of pairs) {
        if (!pair) {
          continue;
        }
        const eqIdx = pair.indexOf('=');
        const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
        const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : '';
        let key: string;
        let val: string;
        try {
          key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
          val = decodeURIComponent(rawVal.replace(/\+/g, ' '));
        } catch {
          return err(new ValidationError({ field: 'params', reason: 'invalid_query' }));
        }
        if (!key) {
          continue;
        }
        const lowerKey = key.toLowerCase();
        if (lowerKey === 'password' || lowerKey === 'pass' || lowerKey === 'pwd') {
          continue;
        }
        params[key] = val;
      }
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

