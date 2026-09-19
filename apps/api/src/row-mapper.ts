import { ValidationError } from '@krona/core';

export interface SkippedRow {
  readonly field: string;
  readonly reason: string;
  readonly message?: string;
}

export interface MappedRows<T> {
  readonly items: readonly T[];
  readonly skippedCount: number;
  readonly skippedReasons: readonly SkippedRow[];
}

export function rowsFrom<Row = Record<string, unknown>>(
  result: unknown,
): readonly Row[] {
  if (
    result !== null &&
    typeof result === 'object' &&
    'rows' in result &&
    Array.isArray((result as { rows: unknown }).rows)
  ) {
    return (result as { rows: readonly Row[] }).rows;
  }
  if (Array.isArray(result)) {
    return result as readonly Row[];
  }
  return [];
}

export function mapRow<Row, T>(
  row: Row,
  mapper: (row: Row) => T,
): T {
  return mapper(row);
}

export function mapRows<Row, T>(
  rows: readonly Row[],
  mapper: (row: Row) => T,
): MappedRows<T> {
  const items: T[] = [];
  const skippedReasons: SkippedRow[] = [];

  for (const row of rows) {
    try {
      const item = mapper(row);
      items.push(item);
    } catch (error: unknown) {
      let field = 'unknown';
      let reason = 'invalid_value';
      let message: string | undefined;

      if (error instanceof ValidationError) {
        message = error.message;
        const details = error.details;
        if (typeof details === 'object' && details !== null) {
          const det = details as Record<string, unknown>;
          if (typeof det.field === 'string') {
            field = det.field;
          }
          if (typeof det.reason === 'string') {
            reason = det.reason;
          }
        }
      } else if (typeof error === 'object' && error !== null) {
        const errObj = error as Record<string, unknown>;
        if (typeof errObj.message === 'string') {
          message = errObj.message;
        }
        if (typeof errObj.field === 'string') {
          field = errObj.field;
        }
        if (typeof errObj.reason === 'string') {
          reason = errObj.reason;
        }
        if (typeof errObj.details === 'object' && errObj.details !== null) {
          const det = errObj.details as Record<string, unknown>;
          if (typeof det.field === 'string') {
            field = det.field;
          }
          if (typeof det.reason === 'string') {
            reason = det.reason;
          }
        }
      } else {
        message = String(error);
      }

      console.error(
        JSON.stringify({
          level: 'error',
          message: 'row_skipped',
          field,
          reason,
        }),
      );

      skippedReasons.push(
        Object.freeze({
          field,
          reason,
          ...(message !== undefined ? { message } : {}),
        }),
      );
    }
  }

  return Object.freeze({
    items: Object.freeze(items),
    skippedCount: skippedReasons.length,
    skippedReasons: Object.freeze(skippedReasons),
  });
}
