import { ok, type Result, type ValidationError } from '@krona/core';

export interface LanguageRange {
  readonly tag: string; // напр. 'en-US', 'fr', '*'
  readonly q: number;   // 0..1
}

function parseQValue(raw: string): number {
  const trimmed = raw.trim().replace(/^"|"$/g, '').trim();
  if (trimmed === '') {
    return 1;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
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

interface IntermediateRange {
  readonly tag: string;
  readonly q: number;
  readonly index: number;
}

export function parseAcceptLanguage(
  header: string | undefined,
): Result<LanguageRange[], ValidationError> {
  if (typeof header !== 'string') {
    return ok([]);
  }

  const trimmedHeader = header.trim();
  if (trimmedHeader === '') {
    return ok([]);
  }

  const rawEntries = splitRespectingQuotes(trimmedHeader, ',');
  const entries: IntermediateRange[] = [];
  let orderIndex = 0;

  for (const rawEntry of rawEntries) {
    const entry = rawEntry.trim();
    if (entry === '') {
      continue;
    }

    const parts = splitRespectingQuotes(entry, ';');
    const rawTag = parts[0]?.trim() ?? '';
    if (rawTag === '') {
      continue;
    }

    let q = 1;
    for (let j = 1; j < parts.length; j++) {
      const part = parts[j]?.trim();
      if (!part) {
        continue;
      }
      const eqIdx = part.indexOf('=');
      if (eqIdx === -1) {
        continue;
      }
      const paramKey = part.slice(0, eqIdx).trim().toLowerCase();
      if (paramKey === 'q') {
        const paramVal = part.slice(eqIdx + 1).trim();
        q = parseQValue(paramVal);
        break;
      }
    }

    if (q > 0) {
      entries.push({
        tag: rawTag,
        q,
        index: orderIndex++,
      });
    }
  }

  entries.sort((a, b) => {
    if (b.q !== a.q) {
      return b.q - a.q;
    }
    return a.index - b.index;
  });

  const result: LanguageRange[] = entries.map(({ tag, q }) => ({ tag, q }));
  return ok(result);
}

export interface NegotiateLocaleOptions {
  readonly supported: readonly string[];
  readonly fallback: string;
}

export function negotiateLocale(
  _header: string | undefined,
  _options: { supported: readonly string[]; fallback: string },
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

