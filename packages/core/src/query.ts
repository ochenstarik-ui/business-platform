/**
 * Type-safe sort / filter specs bound to a field whitelist.
 *
 * `SortSpec<Fields>` / `FilterSpec<Fields>` take a string-literal union
 * (or `keyof SomeRecord`). Passing a field outside that union is a
 * TypeScript compile error — no runtime whitelist table needed for the type check.
 *
 * Example:
 *   type OrderFields = 'id' | 'createdAt' | 'status';
 *   const ok: SortSpec<OrderFields> = { field: 'createdAt', direction: 'asc' };
 *   // @ts-expect-error — 'password' is not in OrderFields
 *   const bad: SortSpec<OrderFields> = { field: 'password', direction: 'asc' };
 */

export type SortDirection = 'asc' | 'desc';

export type SortSpec<Fields extends string> = {
  readonly field: Fields;
  readonly direction: SortDirection;
};

/** Comparison / membership operators for filter expressions. */
export type FilterOperator =
  | 'eq'
  | 'ne'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'contains';

export type FilterSpec<Fields extends string> = {
  readonly field: Fields;
  readonly op: FilterOperator;
  readonly value: unknown;
};

/** Helper to build a SortSpec while preserving the Fields generic. */
export function sortBy<Fields extends string>(
  field: Fields,
  direction: SortDirection = 'asc',
): SortSpec<Fields> {
  return { field, direction };
}

/** Helper to build a FilterSpec while preserving the Fields generic. */
export function filterBy<Fields extends string>(
  field: Fields,
  op: FilterOperator,
  value: unknown,
): FilterSpec<Fields> {
  return { field, op, value };
}
