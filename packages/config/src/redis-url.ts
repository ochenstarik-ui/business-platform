/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export interface RedisUrlParts {
  scheme: string;        // redis | rediss
  host: string;
  port: number;          // по умолчанию 6379
  db?: number;           // индекс БД из пути (/0, /1, ...), если задан
  username?: string;     // ACL-пользователь, если задан
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}

const SUPPORTED_SCHEMES = new Set(['redis', 'rediss']);
const DEFAULT_PORT = 6379;

/**
 * Parses and validates a Redis connection URL into structured parts.
 * Never leaks credentials in the return value or ValidationError.
 */
export function parseRedisUrl(url: string): Result<RedisUrlParts, ValidationError> {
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

    let authority: string;
    let rest: string;

    const firstSlash = afterScheme.indexOf('/');
    if (firstSlash !== -1) {
      authority = afterScheme.slice(0, firstSlash);
      rest = afterScheme.slice(firstSlash);
    } else {
      const lastAt = afterScheme.lastIndexOf('@');
      let hostAndRest: string;
      let userInfoPrefix = '';
      if (lastAt !== -1) {
        const questionIdx = afterScheme.indexOf('?');
        if (questionIdx !== -1 && lastAt > questionIdx) {
          hostAndRest = afterScheme;
        } else {
          userInfoPrefix = afterScheme.slice(0, lastAt + 1);
          hostAndRest = afterScheme.slice(lastAt + 1);
        }
      } else {
        hostAndRest = afterScheme;
      }

      let delimIdx = hostAndRest.length;
      for (let i = 0; i < hostAndRest.length; i++) {
        const ch = hostAndRest[i];
        if (ch === '?' || ch === '#') {
          delimIdx = i;
          break;
        }
      }
      authority = userInfoPrefix + hostAndRest.slice(0, delimIdx);
      rest = hostAndRest.slice(delimIdx);
    }

    const lastAtIdx = authority.lastIndexOf('@');
    const hostPort = lastAtIdx >= 0 ? authority.slice(lastAtIdx + 1) : authority;
    const userInfo = lastAtIdx >= 0 ? authority.slice(0, lastAtIdx) : undefined;

    if (hostPort === '' || hostPort.startsWith(':')) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    let username: string | undefined;
    if (userInfo !== undefined) {
      const colonIdx = userInfo.indexOf(':');
      const rawUser = colonIdx >= 0 ? userInfo.slice(0, colonIdx) : userInfo;
      if (rawUser !== '') {
        try {
          username = decodeURIComponent(rawUser);
        } catch {
          return err(new ValidationError({ field: 'username', reason: 'invalid_username' }));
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
      if (hostCandidate === '[]') {
        return err(new ValidationError({ field: 'host', reason: 'invalid_host' }));
      }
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
        if (hostPort.indexOf(':', colonIdx + 1) >= 0) {
          return err(new ValidationError({ field: 'host', reason: 'invalid_host' }));
        }
        hostCandidate = hostPort.slice(0, colonIdx);
        portStr = hostPort.slice(colonIdx + 1);
      } else {
        hostCandidate = hostPort;
      }
    }

    if (!hostCandidate || hostCandidate.trim() === '' || /\s/.test(hostCandidate)) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

    let host: string;
    try {
      host = decodeURIComponent(hostCandidate);
    } catch {
      return err(new ValidationError({ field: 'host', reason: 'invalid_host' }));
    }

    if (!host || host.trim() === '' || /\s/.test(host)) {
      return err(new ValidationError({ field: 'host', reason: 'missing_host' }));
    }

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

    let queryStart = rest.indexOf('?');
    let fragmentStart = rest.indexOf('#');

    let rawPath: string;
    let rawQuery: string | undefined;

    if (queryStart !== -1) {
      rawPath = rest.slice(0, queryStart);
      if (fragmentStart !== -1 && fragmentStart > queryStart) {
        rawQuery = rest.slice(queryStart + 1, fragmentStart);
      } else {
        rawQuery = rest.slice(queryStart + 1);
      }
    } else if (fragmentStart !== -1) {
      rawPath = rest.slice(0, fragmentStart);
    } else {
      rawPath = rest;
    }

    let db: number | undefined;
    if (rawPath !== '' && rawPath !== '/') {
      if (!rawPath.startsWith('/')) {
        return err(new ValidationError({ field: 'db', reason: 'invalid_db' }));
      }
      const dbSegment = rawPath.slice(1);
      let decodedDbSegment: string;
      try {
        decodedDbSegment = decodeURIComponent(dbSegment);
      } catch {
        return err(new ValidationError({ field: 'db', reason: 'invalid_db' }));
      }
      if (!/^\d+$/.test(decodedDbSegment)) {
        return err(new ValidationError({ field: 'db', reason: 'invalid_db' }));
      }
      const dbNum = Number(decodedDbSegment);
      if (!Number.isSafeInteger(dbNum) || dbNum < 0) {
        return err(new ValidationError({ field: 'db', reason: 'invalid_db' }));
      }
      db = dbNum;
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

    const parts: RedisUrlParts = {
      scheme,
      host,
      port,
      ...(db !== undefined ? { db } : {}),
      ...(username !== undefined ? { username } : {}),
      params,
    };

    return ok(parts);
  } catch {
    return err(new ValidationError({ field: 'url', reason: 'invalid_url' }));
  }
}
