import { type FilterSpec } from '@krona/core';

export function appendFilter<F extends string>(
  clauses: string[],
  parameters: unknown[],
  filter: FilterSpec<F>,
  sqlFields: Readonly<Record<F, string>>,
): void {
  void clauses;
  void parameters;
  void filter;
  void sqlFields;
  throw new Error('не реализовано');
}

export function sortExpression<F extends string>(
  field: F,
  sqlFields: Readonly<Record<F, string>>,
  nullableFields?: ReadonlySet<F>,
): string {
  void field;
  void sqlFields;
  void nullableFields;
  throw new Error('не реализовано');
}
