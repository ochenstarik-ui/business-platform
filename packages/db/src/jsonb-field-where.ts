import { type Result, ValidationError } from '@krona/core';

export interface JsonbFieldWhere {
  readonly sql: string;
  readonly nextParamIndex: number;
}

export function buildJsonbFieldWhere(
  column: unknown,
  fieldKey: unknown,
  paramIndex: unknown,
): Result<JsonbFieldWhere, ValidationError> {
  void column;
  void fieldKey;
  void paramIndex;
  throw new Error('не реализовано');
}
