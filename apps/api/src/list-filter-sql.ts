import { type FilterSpec } from '@krona/core';
import { validation } from './validation-error.js';

export function appendFilter<F extends string>(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<F>,
  sqlFields: Readonly<Record<F, string>>,
): void {
  const column = sqlFields[filter.field];
  const add = (value: unknown): string => {
    parameters.push(value);
    return `$${parameters.length}`;
  };
  if (filter.op === 'in') {
    const values = String(filter.value)
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    if (values.length === 0) throw validation('filter_value', 'invalid_list');
    clauses.push(`${column}::text = ANY(${add(values)}::text[])`);
    return;
  }
  if (filter.op === 'contains') {
    const escaped = String(filter.value).replace(/[\\%_]/g, '\\$&');
    clauses.push(`${column} ILIKE ${add(`%${escaped}%`)} ESCAPE '\\'`);
    return;
  }
  const operators = { eq: '=', ne: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;
  clauses.push(`${column}::text ${operators[filter.op]} ${add(String(filter.value))}`);
}

export function sortExpression<F extends string>(
  field: F,
  sqlFields: Readonly<Record<F, string>>,
  nullableFields?: ReadonlySet<F>,
): string {
  const column = sqlFields[field];
  return nullableFields?.has(field) ? `COALESCE(${column}, '')` : column;
}
