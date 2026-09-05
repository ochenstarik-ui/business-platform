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
  const first = value[0];
  if (first === undefined) {
    return false;
  }
  // Leading apostrophe is also prefixed so strip() can peel exactly one layer
  // without corrupting values that already started with `'=...`.
  if (first === "'") {
    return true;
  }
  return FORMULA_START.has(first);
}

/**
 * Neutralize spreadsheet formula injection.
 *
 * Technique: prefix a single ASCII apostrophe (`'`) when the value starts with
 * `=`, `+`, `-`, `@`, TAB, CR, or already starts with `'`. Spreadsheet apps
 * treat the cell as text. The prefix survives W-40's default `trim: true`
 * (unlike a bare TAB). Reverse with {@link stripExportSafetyPrefix} after
 * `parseTabularData` so logical data round-trips.
 */
export function neutralizeFormulaInjection(value: string): string {
  if (!needsFormulaNeutralization(value)) {
    return value;
  }
  return `'${value}`;
}

/**
 * Remove one safety prefix added by {@link neutralizeFormulaInjection}.
 * Strips a leading `'` only when the next character is a formula starter or
 * another `'`. Safe on every cell from an export produced by this module.
 */
export function stripExportSafetyPrefix(value: string): string {
  if (value.length < 2 || value[0] !== "'") {
    return value;
  }
  const second = value[1];
  if (second === undefined) {
    return value;
  }
  if (second === "'" || FORMULA_START.has(second)) {
    return value.slice(1);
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
