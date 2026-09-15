/**
 * @krona/core - Tabular Data Import & Matching (W-40)
 * Pure functions: parsing, column mapping, schema validation via W-22 primitives,
 * preview generation without DB / network / file I/O.
 */

import { stripExportSafetyPrefix } from './data-export.js';
import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import type { Schema, ValidationIssue } from './validation.js';

// ============================================================================
// Types & Options
// ============================================================================

export type TabularDelimiter = ',' | ';' | '\t' | '|';

export type TabularParseOptions = {
  /** Field delimiter. If omitted, auto-detected from header (defaults to ',') */
  readonly delimiter?: TabularDelimiter | undefined;
  /** Whether the first non-empty row is a header row. Default: true */
  readonly hasHeader?: boolean | undefined;
  /** Custom header names (required if hasHeader is false) */
  readonly headers?: readonly string[] | undefined;
  /** Trim unquoted cell whitespace. Default: true */
  readonly trim?: boolean | undefined;
  /** Skip completely empty lines. Default: true */
  readonly skipEmptyLines?: boolean | undefined;
  /** Undo spreadsheet formula-injection safety prefix (strip leading apostrophe). Default: false */
  readonly undoExportSafetyPrefix?: boolean | undefined;
};

export type ImportLimits = {
  /** Maximum number of data rows (excluding header). Default: 10_000 */
  readonly maxRows?: number | undefined;
  /** Maximum input size in bytes/characters. Default: 10 * 1024 * 1024 (10 MB) */
  readonly maxBytes?: number | undefined;
  /** Maximum number of columns per row. Default: 100 */
  readonly maxColumns?: number | undefined;
  /** Maximum length of a single cell. Default: 65_536 */
  readonly maxCellLength?: number | undefined;
};

export type ResolvedImportLimits = {
  readonly maxRows: number;
  readonly maxBytes: number;
  readonly maxColumns: number;
  readonly maxCellLength: number;
};

export const DEFAULT_IMPORT_LIMITS: ResolvedImportLimits = Object.freeze({
  maxRows: 10_000,
  maxBytes: 10 * 1024 * 1024,
  maxColumns: 100,
  maxCellLength: 65_536,
});

export type TabularRow = {
  /** 1-based physical line number in source input */
  readonly rowNumber: number;
  /** Raw cell values in column order */
  readonly cells: readonly string[];
  /** Key-value record keyed by header name (or col_1, col_2...) */
  readonly values: Record<string, string>;
};

export type TabularDataset = {
  readonly headers: readonly string[];
  readonly rows: readonly TabularRow[];
  readonly parseErrors: readonly ImportError[];
};

export type BuiltinTransform =
  | 'string'
  | 'int'
  | 'number'
  | 'boolean'
  | 'trim'
  | 'lowercase'
  | 'uppercase';

export type ColumnTransformFn = (value: string, rowNumber: number) => unknown;

export type ColumnMapping<TField extends string = string> = {
  /** Source header name (case-insensitive) or 0-based/1-based column index */
  readonly source: string | number;
  /** Target entity field name */
  readonly target: TField;
  /** Optional transformation */
  readonly transform?: BuiltinTransform | ColumnTransformFn | undefined;
  /** Default value used when cell is missing or empty string */
  readonly defaultValue?: unknown;
};

export type ColumnMappings<TField extends string = string> =
  | readonly ColumnMapping<TField>[]
  | Record<string, TField>;

export type ImportError = {
  /** 1-based row number in tabular data */
  readonly row: number;
  /** 1-based column number if known */
  readonly column?: number | undefined;
  /** Column header name if known */
  readonly columnName?: string | undefined;
  /** Entity field name if mapped */
  readonly field?: string | undefined;
  /** Machine-readable error code */
  readonly code: string;
  /** Human-readable technical description */
  readonly message: string;
  /** Raw unparsed/rejected value */
  readonly rawValue?: string | undefined;
};

export type DuplicateKeyPolicy = 'reject' | 'last_wins';

export type ImportPreviewInput<TEntity extends Record<string, unknown>> = {
  /** Tabular data: string, array of lines, or pre-parsed TabularDataset */
  readonly data: string | readonly string[] | TabularDataset;
  /** Column mappings (data, not code). Unmapped columns are ignored */
  readonly mappings: ColumnMappings<keyof TEntity & string>;
  /** Schema from W-22 (packages/core/src/validation.ts) to validate each row */
  readonly schema: Schema<TEntity>;
  /**
   * Update key: entity field name to match against existing records.
   * If omitted, import operates in 'create_only' mode.
   */
  readonly updateKey?: (keyof TEntity & string) | undefined;
  /**
   * Existing records snapshot for matching against updateKey.
   * Can be an array or Map/ReadonlyMap of [keyValue, TEntity].
   */
  readonly existingRecords?:
    | readonly TEntity[]
    | ReadonlyMap<unknown, TEntity>
    | undefined;
  /**
   * Policy for duplicate update keys occurring within the input file itself.
   * 'reject': subsequent duplicate rows are rejected as errors (default, safe).
   * 'last_wins': subsequent duplicate row overrides prior row in the preview.
   */
  readonly duplicateKeyPolicy?: DuplicateKeyPolicy | undefined;
  /** Input size and row limits */
  readonly limits?: ImportLimits | undefined;
  /** Parsing options */
  readonly options?: TabularParseOptions | undefined;
};

export type ImportAction<TEntity> = {
  readonly row: number;
  readonly data: TEntity;
  readonly existing?: TEntity | undefined;
  readonly changedFields?: readonly (keyof TEntity & string)[] | undefined;
};

export type RejectedRow = {
  readonly row: number;
  readonly raw: Record<string, string>;
  readonly errors: readonly ImportError[];
};

export type ImportPreviewSummary = {
  readonly totalRows: number;
  readonly validRows: number;
  readonly invalidRows: number;
  readonly toCreateCount: number;
  readonly toUpdateCount: number;
  readonly unchangedCount: number;
  readonly mode: 'create_only' | 'update_or_create';
  readonly updateKey?: string | undefined;
};

export type ImportPreviewResult<TEntity> = {
  readonly summary: ImportPreviewSummary;
  readonly toCreate: readonly ImportAction<TEntity>[];
  readonly toUpdate: readonly ImportAction<TEntity>[];
  readonly unchanged: readonly ImportAction<TEntity>[];
  readonly rejected: readonly RejectedRow[];
  readonly errors: readonly ImportError[];
};

// ============================================================================
// 1. Tabular Parser (RFC 4180 compliant)
// ============================================================================

function detectDelimiter(headerLine: string): TabularDelimiter {
  const counts: Record<TabularDelimiter, number> = {
    ',': 0,
    ';': 0,
    '\t': 0,
    '|': 0,
  };
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes && (ch === ',' || ch === ';' || ch === '\t' || ch === '|')) {
      counts[ch] += 1;
    }
  }
  let bestDelim: TabularDelimiter = ',';
  let maxCount = 0;
  for (const delim of [';', '\t', '|', ','] as const) {
    if (counts[delim] > maxCount) {
      maxCount = counts[delim];
      bestDelim = delim;
    }
  }
  return bestDelim;
}

export function parseTabularData(
  input: string | readonly string[],
  options?: TabularParseOptions,
  limits?: ImportLimits,
): Result<TabularDataset, ValidationError> {
  const mergedLimits: ResolvedImportLimits = {
    maxRows: limits?.maxRows ?? DEFAULT_IMPORT_LIMITS.maxRows,
    maxBytes: limits?.maxBytes ?? DEFAULT_IMPORT_LIMITS.maxBytes,
    maxColumns: limits?.maxColumns ?? DEFAULT_IMPORT_LIMITS.maxColumns,
    maxCellLength: limits?.maxCellLength ?? DEFAULT_IMPORT_LIMITS.maxCellLength,
  };

  const trim = options?.trim ?? true;
  const skipEmptyLines = options?.skipEmptyLines ?? true;
  const hasHeader = options?.hasHeader ?? true;
  const undoExportSafetyPrefix = options?.undoExportSafetyPrefix ?? false;

  // Normalize input into a single string
  let text: string;
  if (typeof input === 'string') {
    text = input;
  } else {
    text = input.join('\n');
  }

  // Size limit check
  if (text.length > mergedLimits.maxBytes) {
    return err(
      new ValidationError({
        issues: [
          {
            path: '(root)',
            reason: `import_size_exceeded: input size ${text.length} bytes exceeds maximum limit of ${mergedLimits.maxBytes} bytes`,
          },
        ],
      }),
    );
  }

  // Determine delimiter
  let delimiter = options?.delimiter;
  if (!delimiter) {
    const firstNewline = text.indexOf('\n');
    const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
    delimiter = detectDelimiter(firstLine);
  }

  const parseErrors: ImportError[] = [];
  const rawRows: { rowNumber: number; cells: string[] }[] = [];

  let currentRowNumber = 1;
  let currentStartLine = 1;
  let currentCell = '';
  let currentCells: string[] = [];
  let inQuotes = false;
  let quoteEnded = false;
  let cellCountInRow = 0;

  const len = text.length;
  for (let i = 0; i < len; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        // Check for escaped quote ""
        if (i + 1 < len && text[i + 1] === '"') {
          currentCell += '"';
          i += 1; // Skip second quote
        } else {
          // Quote closed
          inQuotes = false;
          quoteEnded = true;
        }
      } else {
        if (ch === '\n') {
          currentRowNumber += 1;
        } else if (ch === '\r') {
          if (i + 1 < len && text[i + 1] === '\n') {
            currentRowNumber += 1;
            i += 1;
          } else {
            currentRowNumber += 1;
          }
        }
        currentCell += ch;
        if (currentCell.length > mergedLimits.maxCellLength) {
          parseErrors.push({
            row: currentStartLine,
            column: cellCountInRow + 1,
            code: 'cell_too_long',
            message: `Cell length exceeds maximum of ${mergedLimits.maxCellLength} characters`,
          });
        }
      }
    } else {
      // Not in quotes
      if (ch === '"') {
        if (currentCell.length === 0 && !quoteEnded) {
          inQuotes = true;
        } else {
          // Unexpected quote in unquoted field
          parseErrors.push({
            row: currentStartLine,
            column: cellCountInRow + 1,
            code: 'invalid_quote',
            message: `Unexpected quote inside unquoted field at line ${currentRowNumber}`,
          });
          currentCell += ch;
        }
      } else if (ch === delimiter) {
        // End of cell
        const cellValue = trim && !quoteEnded ? currentCell.trim() : currentCell;
        currentCells.push(cellValue);
        cellCountInRow += 1;
        currentCell = '';
        quoteEnded = false;
      } else if (ch === '\r' || ch === '\n') {
        // End of line
        if (ch === '\r' && i + 1 < len && text[i + 1] === '\n') {
          i += 1;
        }

        const cellValue = trim && !quoteEnded ? currentCell.trim() : currentCell;
        currentCells.push(cellValue);
        cellCountInRow += 1;

        // Column limit: check at row end so the last cell is included (FND-CORE-13)
        if (cellCountInRow > mergedLimits.maxColumns) {
          parseErrors.push({
            row: currentStartLine,
            column: cellCountInRow,
            code: 'too_many_columns',
            message: `Row column count exceeds limit of ${mergedLimits.maxColumns}`,
          });
        }

        // Check empty line
        const isEmptyLine =
          currentCells.length === 1 && currentCells[0] === '';

        if (!skipEmptyLines || !isEmptyLine) {
          rawRows.push({
            rowNumber: currentStartLine,
            cells: currentCells,
          });

          // Row limit check
          const dataRowCount = hasHeader ? rawRows.length - 1 : rawRows.length;
          if (dataRowCount > mergedLimits.maxRows) {
            return err(
              new ValidationError({
                issues: [
                  {
                    path: '(root)',
                    reason: `import_row_limit_exceeded: data row count exceeds maximum limit of ${mergedLimits.maxRows} rows`,
                  },
                ],
              }),
            );
          }
        }

        currentRowNumber += 1;
        currentStartLine = currentRowNumber;
        currentCells = [];
        currentCell = '';
        quoteEnded = false;
        cellCountInRow = 0;
      } else {
        currentCell += ch;
        quoteEnded = false;
        if (currentCell.length > mergedLimits.maxCellLength) {
          parseErrors.push({
            row: currentStartLine,
            column: cellCountInRow + 1,
            code: 'cell_too_long',
            message: `Cell length exceeds maximum of ${mergedLimits.maxCellLength} characters`,
          });
        }
      }
    }
  }

  // Handle remaining content at EOF
  if (inQuotes) {
    parseErrors.push({
      row: currentStartLine,
      column: cellCountInRow + 1,
      code: 'unclosed_quote',
      message: `Unclosed quote at line ${currentStartLine}`,
    });
  }

  // Flush last row if there is remaining content
  if (currentCells.length > 0 || currentCell.length > 0 || quoteEnded) {
    const cellValue = trim && !quoteEnded ? currentCell.trim() : currentCell;
    currentCells.push(cellValue);
    cellCountInRow += 1;

    // Column limit at EOF (same path as newline) so last cell is counted (FND-CORE-13)
    if (cellCountInRow > mergedLimits.maxColumns) {
      parseErrors.push({
        row: currentStartLine,
        column: cellCountInRow,
        code: 'too_many_columns',
        message: `Row column count exceeds limit of ${mergedLimits.maxColumns}`,
      });
    }

    const isEmptyLine = currentCells.length === 1 && currentCells[0] === '';
    if (!skipEmptyLines || !isEmptyLine) {
      rawRows.push({
        rowNumber: currentStartLine,
        cells: currentCells,
      });

      const dataRowCount = hasHeader ? rawRows.length - 1 : rawRows.length;
      if (dataRowCount > mergedLimits.maxRows) {
        return err(
          new ValidationError({
            issues: [
              {
                path: '(root)',
                reason: `import_row_limit_exceeded: data row count exceeds maximum limit of ${mergedLimits.maxRows} rows`,
              },
            ],
          }),
        );
      }
    }
  }

  // Determine headers
  let headers: string[] = [];
  let dataRows: { rowNumber: number; cells: string[] }[] = [];

  if (hasHeader) {
    if (rawRows.length > 0 && rawRows[0]) {
      headers = rawRows[0].cells.map((h, idx) => {
        let base = h;
        if (trim) {
          base = base.trim();
        }
        if (!base) {
          base = `col_${idx + 1}`;
        }
        return undoExportSafetyPrefix ? stripExportSafetyPrefix(base) : base;
      });
      dataRows = rawRows.slice(1);
    } else {
      headers = options?.headers ? [...options.headers] : [];
      dataRows = [];
    }
  } else {
    if (options?.headers && options.headers.length > 0) {
      headers = [...options.headers];
    } else if (rawRows.length > 0) {
      const maxCol = Math.max(...rawRows.map((r) => r.cells.length));
      headers = Array.from({ length: maxCol }, (_, i) => `col_${i + 1}`);
    } else {
      headers = [];
    }
    dataRows = rawRows;
  }

  // Build TabularRow objects
  const rows: TabularRow[] = dataRows.map((raw) => {
    const cells = undoExportSafetyPrefix
      ? raw.cells.map((c) => stripExportSafetyPrefix(c))
      : raw.cells;
    const values: Record<string, string> = {};
    for (let i = 0; i < headers.length; i += 1) {
      const header = headers[i];
      if (header !== undefined) {
        values[header] = i < cells.length && cells[i] !== undefined ? cells[i]! : '';
      }
    }
    return {
      rowNumber: raw.rowNumber,
      cells,
      values,
    };
  });

  return ok({
    headers,
    rows,
    parseErrors,
  });
}

// ============================================================================
// 2. Column Mapping & Value Transformation
// ============================================================================

function normalizeMappings<TField extends string>(
  mappings: ColumnMappings<TField>,
): readonly ColumnMapping<TField>[] {
  if (Array.isArray(mappings)) {
    return mappings;
  }
  return Object.entries(mappings).map(([source, target]) => ({
    source,
    target: target as TField,
  }));
}

function applyTransform(
  value: string,
  transform: BuiltinTransform | ColumnTransformFn | undefined,
  rowNumber: number,
): unknown {
  if (!transform) return value;
  if (typeof transform === 'function') {
    return transform(value, rowNumber);
  }
  switch (transform) {
    case 'string':
      return value;
    case 'trim':
      return value.trim();
    case 'lowercase':
      return value.toLowerCase();
    case 'uppercase':
      return value.toUpperCase();
    case 'int': {
      const trimmed = value.trim();
      if (trimmed === '') return undefined;
      const parsed = Number(trimmed);
      return Number.isInteger(parsed) ? parsed : value;
    }
    case 'number': {
      const trimmed = value.trim();
      if (trimmed === '') return undefined;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : value;
    }
    case 'boolean': {
      const lower = value.trim().toLowerCase();
      if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'да') return true;
      if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'нет') return false;
      return value;
    }
    default:
      return value;
  }
}

// ============================================================================
// 3. Import Preview Engine
// ============================================================================

function shallowEqualRecords<TEntity extends Record<string, unknown>>(
  a: TEntity,
  b: TEntity,
  fieldsToCheck: readonly (keyof TEntity & string)[],
): { equal: boolean; changedFields: (keyof TEntity & string)[] } {
  const changedFields: (keyof TEntity & string)[] = [];
  for (const field of fieldsToCheck) {
    const valA = a[field];
    const valB = b[field];
    if (valA !== valB) {
      if (
        typeof valA === 'object' &&
        valA !== null &&
        typeof valB === 'object' &&
        valB !== null
      ) {
        if (JSON.stringify(valA) !== JSON.stringify(valB)) {
          changedFields.push(field);
        }
      } else {
        changedFields.push(field);
      }
    }
  }
  return {
    equal: changedFields.length === 0,
    changedFields,
  };
}

export function previewImport<TEntity extends Record<string, unknown>>(
  input: ImportPreviewInput<TEntity>,
): Result<ImportPreviewResult<TEntity>, ValidationError> {
  let dataset: TabularDataset;
  if (
    typeof input.data === 'object' &&
    input.data !== null &&
    'headers' in input.data &&
    'rows' in input.data
  ) {
    dataset = input.data as TabularDataset;
  } else {
    const parsed = parseTabularData(
      input.data as string | readonly string[],
      input.options,
      input.limits,
    );
    if (!parsed.ok) {
      return err(parsed.error);
    }
    dataset = parsed.value;
  }

  const normalizedMappings = normalizeMappings(input.mappings);
  const duplicateKeyPolicy = input.duplicateKeyPolicy ?? 'reject';

  // Build existing records lookup map by updateKey
  const existingMap = new Map<unknown, TEntity>();
  if (input.updateKey && input.existingRecords) {
    if (input.existingRecords instanceof Map) {
      for (const [k, entity] of input.existingRecords.entries()) {
        existingMap.set(k, entity);
        const entityKey = entity[input.updateKey];
        if (entityKey !== undefined && entityKey !== null) {
          existingMap.set(entityKey, entity);
          if (typeof entityKey === 'string') {
            existingMap.set(entityKey.toLowerCase(), entity);
          }
        }
      }
    } else {
      for (const entity of input.existingRecords as readonly TEntity[]) {
        const entityKey = entity[input.updateKey];
        if (entityKey !== undefined && entityKey !== null) {
          existingMap.set(entityKey, entity);
          if (typeof entityKey === 'string') {
            existingMap.set(entityKey.toLowerCase(), entity);
          }
        }
      }
    }
  }

  // Pre-resolve column indices for mapped targets
  type ResolvedMapping = {
    colIndex: number;
    colName: string;
    target: keyof TEntity & string;
    transform?: BuiltinTransform | ColumnTransformFn | undefined;
    defaultValue?: unknown;
  };

  const resolvedMappings: ResolvedMapping[] = [];
  const headerLowerMap = new Map<string, { name: string; index: number }>();
  dataset.headers.forEach((h, idx) => {
    headerLowerMap.set(h.toLowerCase(), { name: h, index: idx });
  });

  for (const m of normalizedMappings) {
    if (typeof m.source === 'number') {
      const idx = m.source > 0 && m.source <= dataset.headers.length ? m.source - 1 : m.source;
      const colName =
        idx < dataset.headers.length && dataset.headers[idx] !== undefined
          ? dataset.headers[idx]!
          : `col_${idx + 1}`;
      resolvedMappings.push({
        colIndex: idx,
        colName,
        target: m.target,
        transform: m.transform,
        defaultValue: m.defaultValue,
      });
    } else {
      const match = headerLowerMap.get(m.source.toLowerCase());
      if (match) {
        resolvedMappings.push({
          colIndex: match.index,
          colName: match.name,
          target: m.target,
          transform: m.transform,
          defaultValue: m.defaultValue,
        });
      }
      // Unmapped columns or non-existent headers are NOT an error
    }
  }

  const mappedFieldNames = resolvedMappings.map((m) => m.target);

  const toCreate: ImportAction<TEntity>[] = [];
  const toUpdate: ImportAction<TEntity>[] = [];
  const unchanged: ImportAction<TEntity>[] = [];
  const rejected: RejectedRow[] = [];
  const allErrors: ImportError[] = [...dataset.parseErrors];

  // Track duplicate update keys within the input file:
  // key: updateKeyValue -> rowNumber of first appearance
  const seenFileKeys = new Map<unknown, number>();

  for (const row of dataset.rows) {
    const rowErrors: ImportError[] = [];

    // Map row values into entity candidate
    const candidateRecord: Record<string, unknown> = {};

    for (const mapping of resolvedMappings) {
      let rawVal =
        mapping.colIndex < row.cells.length ? row.cells[mapping.colIndex] : undefined;

      if (rawVal === undefined || rawVal === '') {
        if (mapping.defaultValue !== undefined) {
          candidateRecord[mapping.target] = mapping.defaultValue;
          continue;
        }
      }

      if (rawVal !== undefined) {
        try {
          const transformed = applyTransform(rawVal, mapping.transform, row.rowNumber);
          candidateRecord[mapping.target] = transformed;
        } catch (errCatch) {
          const msg = errCatch instanceof Error ? errCatch.message : String(errCatch);
          rowErrors.push({
            row: row.rowNumber,
            column: mapping.colIndex + 1,
            columnName: mapping.colName,
            field: mapping.target,
            code: 'transform_error',
            message: `Failed to transform value '${rawVal}': ${msg}`,
            rawValue: rawVal,
          });
        }
      }
    }

    // 3. Schema validation via W-22 validation primitives
    const parseResult = input.schema.parse(candidateRecord);
    let validatedEntity: TEntity;

    if (!parseResult.ok) {
      const issues: ValidationIssue[] = (parseResult.error.details?.issues as ValidationIssue[]) ?? [];
      for (const issue of issues) {
        const matchedCol = resolvedMappings.find((m) => m.target === issue.path);
        rowErrors.push({
          row: row.rowNumber,
          column: matchedCol ? matchedCol.colIndex + 1 : undefined,
          columnName: matchedCol?.colName,
          field: issue.path,
          code: issue.reason,
          message: `Validation failed for '${issue.path}': ${issue.reason}`,
          rawValue:
            matchedCol && matchedCol.colIndex < row.cells.length
              ? row.cells[matchedCol.colIndex]
              : undefined,
        });
      }
      rejected.push({
        row: row.rowNumber,
        raw: row.values,
        errors: rowErrors,
      });
      allErrors.push(...rowErrors);
      continue;
    } else if (rowErrors.length > 0) {
      rejected.push({
        row: row.rowNumber,
        raw: row.values,
        errors: rowErrors,
      });
      allErrors.push(...rowErrors);
      continue;
    } else {
      validatedEntity = parseResult.value;
    }

    // 5. Update Key and File Duplicate Detection
    if (input.updateKey) {
      const keyValue = validatedEntity[input.updateKey];
      const normalizedKey =
        typeof keyValue === 'string' ? keyValue.toLowerCase() : keyValue;

      if (normalizedKey !== undefined && normalizedKey !== null && normalizedKey !== '') {
        if (seenFileKeys.has(normalizedKey)) {
          const firstSeenRow = seenFileKeys.get(normalizedKey)!;
          if (duplicateKeyPolicy === 'reject') {
            const matchedCol = resolvedMappings.find((m) => m.target === input.updateKey);
            const dupError: ImportError = {
              row: row.rowNumber,
              column: matchedCol ? matchedCol.colIndex + 1 : undefined,
              columnName: matchedCol?.colName,
              field: input.updateKey,
              code: 'duplicate_key_in_file',
              message: `Duplicate update key '${String(keyValue)}' on row ${row.rowNumber}; already seen on row ${firstSeenRow}`,
              rawValue: String(keyValue),
            };
            rejected.push({
              row: row.rowNumber,
              raw: row.values,
              errors: [dupError],
            });
            allErrors.push(dupError);
            continue;
          }
        } else {
          seenFileKeys.set(normalizedKey, row.rowNumber);
        }
      }

      // Check against existing records
      const existing = normalizedKey !== undefined ? existingMap.get(normalizedKey) : undefined;
      if (existing) {
        const { equal, changedFields } = shallowEqualRecords(
          existing,
          validatedEntity,
          mappedFieldNames,
        );
        if (equal) {
          unchanged.push({
            row: row.rowNumber,
            data: validatedEntity,
            existing,
            changedFields: [],
          });
        } else {
          toUpdate.push({
            row: row.rowNumber,
            data: validatedEntity,
            existing,
            changedFields,
          });
        }
      } else {
        toCreate.push({
          row: row.rowNumber,
          data: validatedEntity,
        });
      }
    } else {
      // Create-only mode: no update key provided
      toCreate.push({
        row: row.rowNumber,
        data: validatedEntity,
      });
    }
  }

  const validRows = toCreate.length + toUpdate.length + unchanged.length;
  const invalidRows = rejected.length;
  const totalRows = validRows + invalidRows;

  const summary: ImportPreviewSummary = {
    totalRows,
    validRows,
    invalidRows,
    toCreateCount: toCreate.length,
    toUpdateCount: toUpdate.length,
    unchangedCount: unchanged.length,
    mode: input.updateKey ? 'update_or_create' : 'create_only',
    updateKey: input.updateKey ? String(input.updateKey) : undefined,
  };

  return ok({
    summary,
    toCreate,
    toUpdate,
    unchanged,
    rejected,
    errors: allErrors,
  });
}
