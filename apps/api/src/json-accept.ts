import { err, ok, type Result, ValidationError } from '@krona/core';

function notAcceptable(): ValidationError {
  return new ValidationError({ field: 'accept', reason: 'not_acceptable' });
}

function parseQValue(raw: string): number {
  const trimmed = raw.trim().replace(/^"|"$/g, '');
  if (trimmed === '') {
    return 1;
  }
  const num = Number(trimmed);
  if (Number.isNaN(num)) {
    return 1;
  }
  if (num <= 0) {
    return 0;
  }
  if (num > 1) {
    return 1;
  }
  return num;
}

function splitRespectingQuotes(input: string, delimiter: string): string[] {
  const parts: string[] = [];
  let current = '';
  let inQuotes = false;
  let escapeNext = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (!char) {
      continue;
    }
    if (escapeNext) {
      current += char;
      escapeNext = false;
      continue;
    }
    if (char === '\\' && inQuotes) {
      current += char;
      escapeNext = true;
      continue;
    }
    if (char === '"') {
      inQuotes = !inQuotes;
      current += char;
      continue;
    }
    if (char === delimiter && !inQuotes) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

/**
 * Validates that the Accept header allows application/json.
 *
 * Requirements:
 * 1. Missing header, empty, or whitespace-only -> OK (RFC 9110: missing Accept = wildcard).
 * 2. application/json (case-insensitive, with parameters like ;charset=utf-8) -> OK.
 * 3. Wildcard ranges like "* / *" and "application / *" -> OK.
 * 4. Multiple types list containing acceptable json/wildcard -> OK.
 * 5. Explicit rejection via q=0: application/json;q=0 -> ValidationError { field: 'accept', reason: 'not_acceptable' }.
 *    Similarly "* / *;q=0" or "application / *;q=0" without another acceptable range -> error.
 * 6. Incompatible types without json/wildcard -> error not_acceptable.
 * 7. Case-insensitivity, whitespace trimming, comma-separated lists and semicolon parameters.
 * 8. Pure Result without throwing. Error contains only { field, reason }.
 */
export function requireJsonAccept(header: string | undefined): Result<void, ValidationError> {
  if (typeof header !== 'string') {
    return ok(undefined);
  }

  const trimmed = header.trim();
  if (trimmed === '') {
    return ok(undefined);
  }

  const rawEntries = splitRespectingQuotes(trimmed, ',');
  let validEntriesCount = 0;

  let level3MaxQ: number | undefined = undefined; // application/json
  let level2MaxQ: number | undefined = undefined; // application/*
  let level1MaxQ: number | undefined = undefined; // */*

  for (const rawEntry of rawEntries) {
    const entry = rawEntry.trim();
    if (entry === '') {
      continue;
    }
    validEntriesCount++;

    const parts = splitRespectingQuotes(entry, ';');
    const firstPart = parts[0];
    const mediaRangeRaw = (firstPart ?? '').trim();
    if (mediaRangeRaw === '') {
      continue;
    }

    let type = '';
    let subtype = '';
    const slashIdx = mediaRangeRaw.indexOf('/');
    if (slashIdx === -1) {
      if (mediaRangeRaw === '*') {
        type = '*';
        subtype = '*';
      } else {
        type = mediaRangeRaw.toLowerCase();
      }
    } else {
      type = mediaRangeRaw.slice(0, slashIdx).trim().toLowerCase();
      subtype = mediaRangeRaw.slice(slashIdx + 1).trim().toLowerCase();
    }

    let q = 1.0;
    for (let j = 1; j < parts.length; j++) {
      const part = parts[j];
      if (!part) {
        continue;
      }
      const param = part.trim();
      const eqIdx = param.indexOf('=');
      if (eqIdx === -1) {
        continue;
      }
      const paramKey = param.slice(0, eqIdx).trim().toLowerCase();
      if (paramKey === 'q') {
        const paramVal = param.slice(eqIdx + 1).trim();
        q = parseQValue(paramVal);
        break;
      }
    }

    if (type === 'application' && subtype === 'json') {
      level3MaxQ = level3MaxQ === undefined ? q : Math.max(level3MaxQ, q);
    } else if (type === 'application' && subtype === '*') {
      level2MaxQ = level2MaxQ === undefined ? q : Math.max(level2MaxQ, q);
    } else if (type === '*' && subtype === '*') {
      level1MaxQ = level1MaxQ === undefined ? q : Math.max(level1MaxQ, q);
    }
  }

  if (validEntriesCount === 0) {
    return ok(undefined);
  }

  if (level3MaxQ !== undefined) {
    return level3MaxQ > 0 ? ok(undefined) : err(notAcceptable());
  }

  if (level2MaxQ !== undefined) {
    return level2MaxQ > 0 ? ok(undefined) : err(notAcceptable());
  }

  if (level1MaxQ !== undefined) {
    return level1MaxQ > 0 ? ok(undefined) : err(notAcceptable());
  }

  return err(notAcceptable());
}
