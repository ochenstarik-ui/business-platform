import { type Result, ok, err, ValidationError } from '@krona/core';

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Generates a safe grid of numbered PostgreSQL placeholders for bulk INSERT statements,
 * e.g. ($1, $2, $3), ($4, $5, $6). Values must be bound as parameters; SQL injection is impossible.
 *
 * Requirements:
 * 1. buildValuesPlaceholders(2, 3) -> ok('($1, $2, $3), ($4, $5, $6)')
 * 2. buildValuesPlaceholders(1, 2) -> ok('($1, $2)')
 * 3. startIndex (default 1) shifts numbering: buildValuesPlaceholders(1, 2, 5) -> ok('($5, $6)')
 * 4. rows not a positive integer -> err(ValidationError { field: 'rows', reason: 'invalid_rows' })
 * 5. columns not a positive integer -> err(ValidationError { field: 'columns', reason: 'invalid_columns' })
 * 6. startIndex not a positive integer -> err(ValidationError { field: 'startIndex', reason: 'invalid_start' })
 * 7. Overflow: startIndex + rows * columns - 1 > Number.MAX_SAFE_INTEGER ->
 *    err(ValidationError { field: 'startIndex', reason: 'overflow' }) (checked via BigInt)
 * 8. Counters (not money) - standard integer checks apply. Placeholders are strictly $n.
 *    No throw - only Result. Error codes without reflected input.
 */
export function buildValuesPlaceholders(
  rows: number,
  columns: number,
  startIndex?: number,
): Result<string, ValidationError> {
  try {
    if (typeof rows !== 'number' || !Number.isSafeInteger(rows) || rows < 1) {
      return err(new ValidationError({ field: 'rows', reason: 'invalid_rows' }));
    }

    if (typeof columns !== 'number' || !Number.isSafeInteger(columns) || columns < 1) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_columns' }));
    }

    const start = startIndex === undefined ? 1 : startIndex;

    if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 1) {
      return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
    }

    const startBig = BigInt(start);
    const rowsBig = BigInt(rows);
    const colsBig = BigInt(columns);
    const totalPlaceholders = rowsBig * colsBig;
    const maxPlaceholder = startBig + totalPlaceholders - 1n;

    if (maxPlaceholder > MAX_SAFE_INTEGER_BIGINT) {
      return err(new ValidationError({ field: 'startIndex', reason: 'overflow' }));
    }

    const rowStrings: string[] = new Array(rows);
    let current = start;

    for (let r = 0; r < rows; r++) {
      const colPlaceholders: string[] = new Array(columns);
      for (let c = 0; c < columns; c++) {
        colPlaceholders[c] = `$${current++}`;
      }
      rowStrings[r] = `(${colPlaceholders.join(', ')})`;
    }

    return ok(rowStrings.join(', '));
  } catch {
    return err(new ValidationError({ field: 'startIndex', reason: 'overflow' }));
  }
}
