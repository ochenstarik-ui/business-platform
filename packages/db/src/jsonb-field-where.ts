import { type Result, ok, err, ValidationError } from '@krona/core';
import { isValidFieldKey } from './custom-field-columns.js';
import { quoteIdentifier } from './quote-identifier.js';

export interface JsonbFieldWhere {
  readonly sql: string;
  readonly nextParamIndex: number;
}

/**
 * Builds a safe JSONB field extraction expression for use in SQL queries.
 * Uses the '->>' operator to extract the field value as text.
 * The fieldKey is parameterized via a placeholder ($N) to prevent SQL injection.
 */
export function buildJsonbFieldWhere(
  column: unknown,
  fieldKey: unknown,
  paramIndex: unknown,
): Result<JsonbFieldWhere, ValidationError> {
  const quoteResult = quoteIdentifier(column as string);
  if (!quoteResult.ok) {
    return quoteResult;
  }

  if (!isValidFieldKey(fieldKey)) {
    return err(new ValidationError({ field: 'fieldKey', reason: 'invalid_key' }));
  }

  if (
    typeof paramIndex !== 'number' ||
    !Number.isSafeInteger(paramIndex) ||
    paramIndex < 1 ||
    paramIndex >= Number.MAX_SAFE_INTEGER
  ) {
    return err(new ValidationError({ field: 'paramIndex', reason: 'invalid_type' }));
  }

  return ok(
    Object.freeze({
      sql: `${quoteResult.value} ->> $${paramIndex}`,
      nextParamIndex: paramIndex + 1,
    }),
  );
}
