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

export function mapRows<Row, T>(
  _rows: readonly Row[],
  _mapper: (row: Row) => T,
): MappedRows<T> {
  throw new Error('не реализовано');
}

export function mapRow<Row, T>(
  _row: Row,
  _mapper: (row: Row) => T,
): T {
  throw new Error('не реализовано');
}

export function rowsFrom<Row extends Record<string, unknown> = Record<string, unknown>>(
  _result: unknown,
): readonly Row[] {
  throw new Error('не реализовано');
}
