import { err, ok, type Result, ValidationError } from '@krona/core';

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

function getPrimarySubtag(tag: string): string {
  const trimmed = tag.trim().toLowerCase();
  const hyphenIdx = trimmed.indexOf('-');
  return hyphenIdx === -1 ? trimmed : trimmed.slice(0, hyphenIdx);
}

interface ParsedHeaderRange {
  readonly tag: string;
  readonly q: number;
  readonly headerIndex: number;
}

interface LocaleCandidate {
  readonly locale: string;
  readonly q: number;
  readonly matchType: number; // 3: EXACT, 2: SUBTAG, 1: WILDCARD
  readonly headerIndex: number;
  readonly supportedIndex: number;
}

export function negotiateLocale(
  header: string | undefined,
  options: { supported: readonly string[]; fallback: string },
): Result<string, ValidationError> {
  if (
    !options ||
    typeof options !== 'object' ||
    !Array.isArray(options.supported) ||
    options.supported.length === 0 ||
    options.supported.some((s) => typeof s !== 'string' || s.trim() === '')
  ) {
    return err(
      new ValidationError({
        field: 'supported',
        reason: 'invalid_type',
      }),
    );
  }

  if (typeof options.fallback !== 'string' || options.fallback.trim() === '') {
    return err(
      new ValidationError({
        field: 'fallback',
        reason: 'value_not_allowed',
      }),
    );
  }

  const fallbackLower = options.fallback.toLowerCase();
  const canonicalFallback = options.supported.find(
    (s) => typeof s === 'string' && s.toLowerCase() === fallbackLower,
  );

  if (canonicalFallback === undefined) {
    return err(
      new ValidationError({
        field: 'fallback',
        reason: 'value_not_allowed',
      }),
    );
  }

  const parsed = parseAcceptLanguage(header);
  if (!parsed.ok) {
    return err(parsed.error);
  }

  if (typeof header !== 'string' || header.trim() === '') {
    return ok(canonicalFallback);
  }

  const trimmedHeader = header.trim();
  const rawEntries = splitRespectingQuotes(trimmedHeader, ',');
  const allRanges: ParsedHeaderRange[] = [];
  let headerIndex = 0;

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

    allRanges.push({
      tag: rawTag,
      q,
      headerIndex: headerIndex++,
    });
  }

  if (allRanges.length === 0) {
    return ok(canonicalFallback);
  }

  const zeroRanges = allRanges.filter((r) => r.q === 0);
  const positiveRanges = allRanges.filter((r) => r.q > 0);
  const hasWildcardZero = zeroRanges.some((r) => r.tag === '*');

  function isTagRejected(supportedTag: string): boolean {
    const sLower = supportedTag.toLowerCase();

    for (const r of zeroRanges) {
      if (r.tag === '*') {
        continue;
      }
      const tagLower = r.tag.toLowerCase();
      if (sLower === tagLower) {
        return true;
      }
      if (sLower.startsWith(tagLower + '-')) {
        const hasExactPositive = positiveRanges.some(
          (pr) => pr.tag.toLowerCase() === sLower
        );
        if (!hasExactPositive) {
          return true;
        }
      }
    }

    if (hasWildcardZero) {
      const hasMatch = positiveRanges.some((r) => {
        if (r.tag === '*') return false;
        if (r.tag.toLowerCase() === sLower) return true;
        return getPrimarySubtag(r.tag) === getPrimarySubtag(supportedTag);
      });
      if (!hasMatch) {
        return true;
      }
    }

    return false;
  }

  const candidates: LocaleCandidate[] = [];

  for (let sIdx = 0; sIdx < options.supported.length; sIdx++) {
    const supportedTag = options.supported[sIdx];
    if (typeof supportedTag !== 'string') {
      continue;
    }

    if (isTagRejected(supportedTag)) {
      continue;
    }

    let matchedExplicit = false;

    for (const r of positiveRanges) {
      if (r.tag === '*') {
        continue;
      }
      if (r.tag.toLowerCase() === supportedTag.toLowerCase()) {
        matchedExplicit = true;
        candidates.push({
          locale: supportedTag,
          q: r.q,
          matchType: 3, // EXACT
          headerIndex: r.headerIndex,
          supportedIndex: sIdx,
        });
      } else if (getPrimarySubtag(r.tag) === getPrimarySubtag(supportedTag)) {
        matchedExplicit = true;
        candidates.push({
          locale: supportedTag,
          q: r.q,
          matchType: 2, // SUBTAG
          headerIndex: r.headerIndex,
          supportedIndex: sIdx,
        });
      }
    }

    if (!matchedExplicit) {
      for (const r of positiveRanges) {
        if (r.tag === '*') {
          candidates.push({
            locale: supportedTag,
            q: r.q,
            matchType: 1, // WILDCARD
            headerIndex: r.headerIndex,
            supportedIndex: sIdx,
          });
        }
      }
    }
  }

  candidates.sort((a, b) => {
    // 1) больший q
    if (b.q !== a.q) {
      return b.q - a.q;
    }
    // 2) при равных q — точное совпадение сильнее совпадения по подтегу (EXACT (3) > SUBTAG (2) > WILDCARD (1))
    if (b.matchType !== a.matchType) {
      return b.matchType - a.matchType;
    }
    // 3) при прочих равных — тот диапазон, что раньше в заголовке (меньший headerIndex)
    if (a.headerIndex !== b.headerIndex) {
      return a.headerIndex - b.headerIndex;
    }
    // 4) последний разрыв ничьей — порядок в supported (меньший supportedIndex)
    return a.supportedIndex - b.supportedIndex;
  });

  const best = candidates[0];
  if (best !== undefined) {
    return ok(best.locale);
  }

  return ok(canonicalFallback);
}

