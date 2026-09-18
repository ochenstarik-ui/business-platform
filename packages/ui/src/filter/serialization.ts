import type { FilterSpec } from '@krona/core';
import type {
  DateRangeValue,
  FilterDef,
  FilterValue,
  FilterValues,
  NumberRangeFilterDef,
  NumberRangeValue,
} from './types.js';

export function isMoneyRangeFilter<Fields extends string = string>(
  filter: FilterDef<Fields>,
): boolean {
  if (filter.type === 'money-range') return true;
  if (filter.type === 'number-range') {
    const num = filter as NumberRangeFilterDef<Fields>;
    return num.isMoney === true || num.money === true;
  }
  return false;
}

export function isValidMoneyBoundary(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (val === '') return false;
  return /^-?\d+$/.test(val);
}

export function compareMoneyBoundaries(
  a: string | bigint | number | undefined,
  b: string | bigint | number | undefined,
): number {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  try {
    const aBig = typeof a === 'bigint' ? a : BigInt(a);
    const bBig = typeof b === 'bigint' ? b : BigInt(b);
    if (aBig < bBig) return -1;
    if (aBig > bBig) return 1;
    return 0;
  } catch {
    const aStr = String(a);
    const bStr = String(b);
    if (aStr < bStr) return -1;
    if (aStr > bStr) return 1;
    return 0;
  }
}

export function compareRangeBoundaries(
  min: number | string | undefined,
  max: number | string | undefined,
  isMoney = false,
): number {
  if (min === undefined && max === undefined) return 0;
  if (min === undefined) return -1;
  if (max === undefined) return 1;
  if (isMoney) {
    return compareMoneyBoundaries(min, max);
  }
  const a = Number(min);
  const b = Number(max);
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function isFilterValueEmpty(value: FilterValue): boolean {
  if (value === null || value === undefined || value === '') {
    return true;
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  if (typeof value === 'object') {
    const d = value as DateRangeValue & NumberRangeValue;
    const hasFrom = d.from !== undefined && d.from !== '';
    const hasTo = d.to !== undefined && d.to !== '';
    const hasMin = d.min !== undefined && d.min !== '';
    const hasMax = d.max !== undefined && d.max !== '';
    return !hasFrom && !hasTo && !hasMin && !hasMax;
  }
  return false;
}

export function countActiveFilters<Fields extends string>(
  values: FilterValues<Fields>,
  filters: readonly FilterDef<Fields>[],
): number {
  let count = 0;
  for (const filter of filters) {
    const val = values[filter.field];
    if (!isFilterValueEmpty(val)) {
      count += 1;
    }
  }
  return count;
}

export function serializeFilterValues<Fields extends string>(
  values: FilterValues<Fields>,
): URLSearchParams {
  const params = new URLSearchParams();

  for (const [key, val] of Object.entries(values)) {
    if (isFilterValueEmpty(val as FilterValue)) {
      continue;
    }

    if (Array.isArray(val)) {
      if (val.length > 0) {
        params.set(key, val.join(','));
      }
    } else if (typeof val === 'object' && val !== null) {
      const range = val as DateRangeValue & NumberRangeValue;
      if (range.from !== undefined && range.from !== '') {
        params.set(`${key}_from`, String(range.from));
      }
      if (range.to !== undefined && range.to !== '') {
        params.set(`${key}_to`, String(range.to));
      }
      if (range.min !== undefined && range.min !== '') {
        params.set(`${key}_min`, String(range.min));
      }
      if (range.max !== undefined && range.max !== '') {
        params.set(`${key}_max`, String(range.max));
      }
    } else {
      params.set(key, String(val));
    }
  }

  return params;
}

export function deserializeFilterValues<Fields extends string>(
  search: URLSearchParams | string,
  filters: readonly FilterDef<Fields>[],
): FilterValues<Fields> {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const result: FilterValues<Fields> = {};

  for (const filter of filters) {
    const field = filter.field;

    if (filter.type === 'text') {
      const val = params.get(field);
      if (val !== null && val !== '') {
        result[field] = val;
      }
    } else if (filter.type === 'select') {
      const val = params.get(field);
      if (val !== null && val !== '') {
        if (filter.multiple) {
          result[field] = val.split(',').filter(Boolean);
        } else {
          result[field] = val;
        }
      }
    } else if (filter.type === 'date-range') {
      const from = params.get(`${field}_from`) || undefined;
      const to = params.get(`${field}_to`) || undefined;
      if (from !== undefined || to !== undefined) {
        result[field] = { from, to };
      }
    } else if (filter.type === 'number-range' || filter.type === 'money-range') {
      const isMoney = isMoneyRangeFilter(filter);
      const minRaw = params.get(`${field}_min`);
      const maxRaw = params.get(`${field}_max`);

      if (isMoney) {
        const min = minRaw !== null && isValidMoneyBoundary(minRaw) ? minRaw : undefined;
        const max = maxRaw !== null && isValidMoneyBoundary(maxRaw) ? maxRaw : undefined;
        if (min !== undefined || max !== undefined) {
          result[field] = { min, max };
        }
      } else {
        const min = minRaw !== null && minRaw !== '' ? Number(minRaw) : undefined;
        const max = maxRaw !== null && maxRaw !== '' ? Number(maxRaw) : undefined;
        if (min !== undefined || max !== undefined) {
          result[field] = { min, max };
        }
      }
    }
  }

  return result;
}

export function toFilterSpecs<Fields extends string>(
  values: FilterValues<Fields>,
  filters: readonly FilterDef<Fields>[],
): FilterSpec<Fields>[] {
  const specs: FilterSpec<Fields>[] = [];

  for (const filter of filters) {
    const val = values[filter.field];
    if (isFilterValueEmpty(val)) {
      continue;
    }

    if (filter.type === 'text') {
      specs.push({
        field: filter.field,
        op: filter.operator || 'contains',
        value: val,
      });
    } else if (filter.type === 'select') {
      if (Array.isArray(val)) {
        specs.push({
          field: filter.field,
          op: filter.operator || 'in',
          value: val,
        });
      } else {
        specs.push({
          field: filter.field,
          op: filter.operator || 'eq',
          value: val,
        });
      }
    } else if (filter.type === 'date-range') {
      const range = val as DateRangeValue;
      if (range.from !== undefined && range.from !== '') {
        specs.push({
          field: filter.field,
          op: 'gte',
          value: range.from,
        });
      }
      if (range.to !== undefined && range.to !== '') {
        specs.push({
          field: filter.field,
          op: 'lte',
          value: range.to,
        });
      }
    } else if (filter.type === 'number-range' || filter.type === 'money-range') {
      const range = val as NumberRangeValue;
      if (range.min !== undefined && range.min !== '') {
        specs.push({
          field: filter.field,
          op: 'gte',
          value: range.min,
        });
      }
      if (range.max !== undefined && range.max !== '') {
        specs.push({
          field: filter.field,
          op: 'lte',
          value: range.max,
        });
      }
    }
  }

  return specs;
}
