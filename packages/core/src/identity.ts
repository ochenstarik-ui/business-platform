/**
 * Identity normalization and duplicate-candidate matching.
 * Pure computation only — no DB, no merge decisions.
 *
 * Email policy (conservative by design):
 * - Always: trim surrounding whitespace, lowercase the whole address.
 * - Domain is always lowercased (DNS is case-insensitive).
 * - Local-part lowercasing is for CRM matching; RFC 5321 allows case-sensitive
 *   local parts, but treating them as case-sensitive would miss obvious dupes.
 * - Gmail / Googlemail only: strip `+tag` and remove `.` in the local part —
 *   those providers ignore both. Other domains keep dots and plus-tags as-is,
 *   because Yahoo/Outlook/etc. treat them differently; aggressive stripping
 *   would glue distinct people together.
 * - We never rewrite IDN / punycode here.
 *
 * Phone policy:
 * - Digits are extracted; a leading `+` marks an international form.
 * - `defaultCountryCode` (digits, no `+`) is applied only when the number is
 *   national (no `+`). Without it, result stays partial (`e164` is null,
 *   `countryCodeApplied` is false) — country is never guessed.
 * - A single leading national trunk `0` is stripped before applying the
 *   country code (common ITU-style dialing). Other trunk digits (e.g. RU `8`)
 *   are not rewritten: pass the number already in national or `+CC…` form.
 */

import { createHash } from 'node:crypto';

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export type NormalizedEmail = {
  /** Original trimmed input (before case/provider rules). */
  readonly raw: string;
  /** Matching form after policy above. Empty string if input had no `@`. */
  readonly normalized: string;
  /** True when Gmail-specific local-part rules were applied. */
  readonly gmailRulesApplied: boolean;
};

export type NormalizedPhone = {
  readonly raw: string;
  /** Digits only, no country logic. */
  readonly digits: string;
  /**
   * E.164-like `+{digits}` when country is known; otherwise `null`
   * so callers see that matching must not assume a full international id.
   */
  readonly e164: string | null;
  /** Country code digits applied from the parameter (national form only). */
  readonly countryCode: string | null;
  readonly countryCodeApplied: boolean;
};

export type IdentityFields = {
  readonly email?: string | null;
  readonly phone?: string | null;
  /** Digits only, e.g. `"7"` for Russia. Required for national phone → e164. */
  readonly defaultCountryCode?: string | null;
};

export type MatchKey = {
  /** Hex SHA-256 of the canonical identity payload; empty fields omitted. */
  readonly key: string;
  readonly email: string | null;
  readonly phoneE164: string | null;
  /** True when phone contributed only national digits (no e164). */
  readonly phonePartial: boolean;
};

export type NameSimilarityOptions = {
  /**
   * Minimum similarity in `[0, 1]` to keep a candidate.
   * Similarity = 1 - (editDistance / maxLen) after normalization.
   */
  readonly threshold: number;
  /**
   * Also compare sorted token sequences so "Anna Petrova" ≈ "Petrova Anna".
   * Default true.
   */
  readonly allowTokenReorder?: boolean;
};

export type NameCandidate<T> = {
  readonly item: T;
  readonly name: string;
  /** Similarity in `[0, 1]`. Never a merge verdict. */
  readonly similarity: number;
};

/**
 * Normalize an email for duplicate search. See file header for policy.
 */
export function normalizeEmail(input: string): NormalizedEmail {
  const raw = input.trim();
  if (raw === '' || !raw.includes('@')) {
    return { raw, normalized: '', gmailRulesApplied: false };
  }

  const at = raw.lastIndexOf('@');
  let local = raw.slice(0, at).toLowerCase();
  const domain = raw.slice(at + 1).toLowerCase();

  let gmailRulesApplied = false;
  if (GMAIL_DOMAINS.has(domain)) {
    gmailRulesApplied = true;
    const plus = local.indexOf('+');
    if (plus >= 0) local = local.slice(0, plus);
    local = local.replace(/\./g, '');
  }

  return {
    raw,
    normalized: `${local}@${domain}`,
    gmailRulesApplied,
  };
}

function onlyDigits(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    if (c >= 48 && c <= 57) out += input[i];
  }
  return out;
}

function normalizeCountryCode(cc: string | null | undefined): string | null {
  if (cc == null) return null;
  const digits = onlyDigits(cc);
  return digits === '' ? null : digits;
}

/**
 * Normalize a phone. Country code is never guessed — pass `defaultCountryCode`.
 */
export function normalizePhone(
  input: string,
  defaultCountryCode?: string | null,
): NormalizedPhone {
  const raw = input.trim();
  const hasPlus = /^\s*\+/.test(raw);
  const digits = onlyDigits(raw);
  const ccParam = normalizeCountryCode(defaultCountryCode);

  if (digits === '') {
    return {
      raw,
      digits: '',
      e164: null,
      countryCode: null,
      countryCodeApplied: false,
    };
  }

  if (hasPlus) {
    return {
      raw,
      digits,
      e164: `+${digits}`,
      countryCode: ccParam,
      countryCodeApplied: false,
    };
  }

  // National / ambiguous form — country only if the caller supplied it.
  if (ccParam != null) {
    let national = digits;
    // ITU-style trunk prefix `0` before the national significant number.
    if (national.startsWith('0') && national.length > 1) {
      national = national.slice(1);
    }
    // Already includes the country code without a leading +.
    if (national.startsWith(ccParam) && national.length > ccParam.length) {
      return {
        raw,
        digits,
        e164: `+${national}`,
        countryCode: ccParam,
        countryCodeApplied: true,
      };
    }
    return {
      raw,
      digits,
      e164: `+${ccParam}${national}`,
      countryCode: ccParam,
      countryCodeApplied: true,
    };
  }

  return {
    raw,
    digits,
    e164: null,
    countryCode: null,
    countryCodeApplied: false,
  };
}

/**
 * Stable exact-match key from normalized email / phone.
 * Empty `key` when neither field yields a usable identity signal.
 */
export function identityMatchKey(fields: IdentityFields): MatchKey {
  const emailNorm =
    fields.email != null && fields.email.trim() !== ''
      ? normalizeEmail(fields.email).normalized
      : '';
  const phone =
    fields.phone != null && fields.phone.trim() !== ''
      ? normalizePhone(fields.phone, fields.defaultCountryCode)
      : null;

  const email = emailNorm === '' ? null : emailNorm;
  const phoneE164 = phone?.e164 ?? null;
  const phonePartial = phone != null && phone.e164 == null && phone.digits !== '';
  const phonePart = phoneE164 ?? (phonePartial ? `partial:${phone!.digits}` : null);

  const parts: string[] = [];
  if (email != null) parts.push(`email:${email}`);
  if (phonePart != null) parts.push(`phone:${phonePart}`);

  const key =
    parts.length === 0
      ? ''
      : createHash('sha256').update(parts.join('|'), 'utf8').digest('hex');

  return { key, email, phoneE164, phonePartial };
}

/** Collapse whitespace and lowercase for name comparison. */
export function normalizeName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function tokensSorted(normalized: string): string {
  if (normalized === '') return '';
  return normalized.split(' ').filter(Boolean).sort().join(' ');
}

/** Levenshtein distance over UTF-16 code units (fine for Latin / Cyrillic names). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const rows = b.length + 1;
  let prev = new Array<number>(rows);
  let curr = new Array<number>(rows);
  for (let j = 0; j < rows; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j]! + 1;
      const ins = curr[j - 1]! + 1;
      const sub = prev[j - 1]! + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[b.length]!;
}

/**
 * Similarity in `[0, 1]`: `1 - distance / max(lenA, lenB)`.
 * Empty vs empty → 1; empty vs non-empty → 0.
 */
export function nameSimilarity(a: string, b: string, allowTokenReorder = true): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (na === '' && nb === '') return 1;
  if (na === '' || nb === '') return 0;

  const direct = similarityFromDistance(na, nb);
  if (!allowTokenReorder) return direct;

  const ra = tokensSorted(na);
  const rb = tokensSorted(nb);
  if (ra === na && rb === nb) return direct;
  return Math.max(direct, similarityFromDistance(ra, rb));
}

function similarityFromDistance(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - editDistance(a, b) / maxLen;
}

/**
 * Rank items by name similarity. Returns candidates at/above `threshold`.
 * Does **not** mark anything as a duplicate — caller decides merges.
 */
export function findNameCandidates<T>(
  queryName: string,
  items: readonly T[],
  getName: (item: T) => string,
  options: NameSimilarityOptions,
): NameCandidate<T>[] {
  const { threshold, allowTokenReorder = true } = options;
  if (!(threshold >= 0 && threshold <= 1)) {
    throw new RangeError('threshold must be in [0, 1]');
  }

  const out: NameCandidate<T>[] = [];
  for (const item of items) {
    const name = getName(item);
    const similarity = nameSimilarity(queryName, name, allowTokenReorder);
    if (similarity >= threshold) {
      out.push({ item, name, similarity });
    }
  }
  out.sort((x, y) => y.similarity - x.similarity);
  return out;
}
