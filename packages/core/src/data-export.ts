/**
 * @krona/core - Tabular Data Export (W-44)
 * Pure streaming CSV/TSV writer: column order from data, RFC 4180 escaping,
 * spreadsheet formula-injection neutralization, round-trip with W-40 parser.
 * No file I/O, network, DB, or external libraries.
 */

import type { TabularDelimiter } from './data-import.js';

// ============================================================================
// Types
// ============================================================================

export type TabularExportColumn = {
  /** Field key on each record */
  readonly key: string;
  /** Header label written to the first row (when includeHeader) */
  readonly header: string;
};

export type TabularExportOptions = {
  /** Field delimiter. Default: ',' */
  readonly delimiter?: TabularDelimiter | undefined;
  /** Line ending. Default: '\n' */
  readonly lineEnding?: '\n' | '\r\n' | undefined;
  /** Write a header row from column.header values. Default: true */
  readonly includeHeader?: boolean | undefined;
};

/**
 * Leading characters that make spreadsheet apps treat a cell as a formula
 * or command (OWASP CSV Injection), plus TAB/CR.
 */
const FORMULA_START = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Explicit leading characters skipped when scanning for a formula starter.
 * Not Unicode `\s` (too broad). Tab and CR stay in FORMULA_START: they are
 * dangerous starters on their own; space / LF / NBSP are only skippable noise
 * before a real starter (or apostrophe).
 */
const LEADING_WHITESPACE = new Set([' ', '\t', '\n', '\r', '\u00A0']);

// ============================================================================
// Value → machine string (no locale)
// ============================================================================

/**
 * Convert a record field to a stable machine string.
 * null/undefined → empty; booleans → true/false; numbers via String (no grouping);
 * Date → ISO-8601 UTC; other objects → JSON.stringify.
 */
export function stringifyExportValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (value === Infinity) return 'Infinity';
    if (value === -Infinity) return '-Infinity';
    return String(value);
  }
  if (typeof value === 'bigint') {
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

// ============================================================================
// Formula-injection safety
// ============================================================================

function needsFormulaNeutralization(value: string): boolean {
  if (value.length === 0) {
    return false;
  }
  // Scan past LEADING_WHITESPACE; first significant char decides.
  // Tab/CR are in both sets: FORMULA_START wins when they appear (dangerous
  // starters). All-spaces / LF / NBSP alone are not formulas.
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === undefined) {
      return false;
    }
    if (ch === "'") {
      // Leading apostrophe (after optional skippable whitespace) is prefixed
      // so strip() can peel exactly one layer without corrupting `'=...`.
      return true;
    }
    if (FORMULA_START.has(ch)) {
      return true;
    }
    if (LEADING_WHITESPACE.has(ch)) {
      continue;
    }
    return false;
  }
  return false;
}

/**
 * Neutralize spreadsheet formula injection.
 *
 * Technique: prefix a single ASCII apostrophe (`'`) when the first
 * non-skippable-whitespace character is `=`, `+`, `-`, `@`, TAB, CR, or `'`.
 * Skippable leading whitespace is the explicit set space / TAB / LF / CR /
 * NBSP (not Unicode `\s`). Spreadsheet apps treat the cell as text. The
 * prefix survives W-40's default `trim: true` (unlike a bare TAB). Reverse
 * with {@link stripExportSafetyPrefix} after `parseTabularData` so logical
 * data round-trips.
 */
export function neutralizeFormulaInjection(value: string): string {
  if (!needsFormulaNeutralization(value)) {
    return value;
  }
  return `'${value}`;
}

/**
 * Remove one safety prefix added by {@link neutralizeFormulaInjection}.
 * Strips a leading `'` when the next non-skippable-whitespace character is a
 * formula starter or another `'`. Matches neutralize after leading spaces /
 * LF / NBSP (and keeps TAB/CR as starters). Safe on every cell from an export
 * produced by this module.
 */
export function stripExportSafetyPrefix(value: string): string {
  if (value.length < 2 || value[0] !== "'") {
    return value;
  }
  const rest = value.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === undefined) {
      return value;
    }
    if (ch === "'" || FORMULA_START.has(ch)) {
      return value.slice(1);
    }
    if (LEADING_WHITESPACE.has(ch)) {
      continue;
    }
    return value;
  }
  return value;
}

// ============================================================================
// RFC 4180 field escaping
// ============================================================================

/**
 * Escape a single field for the given delimiter.
 * Quote when the value contains delimiter, `"`, CR, or LF; double internal quotes.
 */
export function escapeTabularField(value: string, delimiter: TabularDelimiter = ','): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r');
  if (!needsQuotes) {
    return value;
  }
  return `"${value.replace(/"/g, '""')}"`;
}

function encodeCell(raw: string, delimiter: TabularDelimiter): string {
  return escapeTabularField(neutralizeFormulaInjection(raw), delimiter);
}

// ============================================================================
// Streaming export
// ============================================================================

/**
 * Stream tabular rows as complete lines (each chunk ends with `lineEnding`).
 * Does not buffer the full document — suitable for large iterables.
 */
export function* exportTabular(
  records: Iterable<Record<string, unknown>>,
  columns: readonly TabularExportColumn[],
  options?: TabularExportOptions,
): Generator<string, void, undefined> {
  const delimiter = options?.delimiter ?? ',';
  const lineEnding = options?.lineEnding ?? '\n';
  const includeHeader = options?.includeHeader ?? true;

  if (includeHeader) {
    const headerLine = columns
      .map((col) => encodeCell(col.header, delimiter))
      .join(delimiter);
    yield `${headerLine}${lineEnding}`;
  }

  for (const record of records) {
    const line = columns
      .map((col) => {
        const raw = stringifyExportValue(record[col.key]);
        return encodeCell(raw, delimiter);
      })
      .join(delimiter);
    yield `${line}${lineEnding}`;
  }
}

/**
 * Convenience: concatenate all streamed chunks into one string.
 * Prefer {@link exportTabular} for large exports.
 */
export function exportTabularToString(
  records: Iterable<Record<string, unknown>>,
  columns: readonly TabularExportColumn[],
  options?: TabularExportOptions,
): string {
  let out = '';
  for (const chunk of exportTabular(records, columns, options)) {
    out += chunk;
  }
  return out;
}
