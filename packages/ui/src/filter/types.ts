import type { FilterOperator, FilterSpec } from '@krona/core';

export type { FilterOperator, FilterSpec };

export interface DateRangeValue {
  from?: string | undefined;
  to?: string | undefined;
}

export interface NumberRangeValue {
  min?: number | string | undefined;
  max?: number | string | undefined;
}

export interface MoneyRangeValue {
  min?: string | undefined;
  max?: string | undefined;
}

export type FilterValue =
  | string
  | number
  | boolean
  | readonly (string | number)[]
  | DateRangeValue
  | NumberRangeValue
  | MoneyRangeValue
  | null
  | undefined;

export type FilterValues<Fields extends string = string> = Partial<Record<Fields, FilterValue>>;

export interface FilterSelectOption {
  value: string | number;
  label: string;
  labelKey?: string | undefined;
}

export interface BaseFilterDef<Fields extends string = string> {
  field: Fields;
  label: string;
  labelKey?: string | undefined;
  operator?: FilterOperator | undefined;
  className?: string | undefined;
}

export interface TextFilterDef<Fields extends string = string> extends BaseFilterDef<Fields> {
  type: 'text';
  placeholder?: string | undefined;
  placeholderKey?: string | undefined;
  debounceMs?: number | undefined;
}

export interface SelectFilterDef<Fields extends string = string> extends BaseFilterDef<Fields> {
  type: 'select';
  options: readonly FilterSelectOption[];
  placeholder?: string | undefined;
  placeholderKey?: string | undefined;
  multiple?: boolean | undefined;
}

export interface DateRangeFilterDef<Fields extends string = string> extends BaseFilterDef<Fields> {
  type: 'date-range';
  fromLabel?: string | undefined;
  fromLabelKey?: string | undefined;
  toLabel?: string | undefined;
  toLabelKey?: string | undefined;
}

export interface NumberRangeFilterDef<Fields extends string = string> extends BaseFilterDef<Fields> {
  type: 'number-range';
  minLabel?: string | undefined;
  minLabelKey?: string | undefined;
  maxLabel?: string | undefined;
  maxLabelKey?: string | undefined;
  step?: number | undefined;
  min?: number | string | undefined;
  max?: number | string | undefined;
  isMoney?: boolean | undefined;
  money?: boolean | undefined;
}

export interface MoneyRangeFilterDef<Fields extends string = string> extends BaseFilterDef<Fields> {
  type: 'money-range';
  minLabel?: string | undefined;
  minLabelKey?: string | undefined;
  maxLabel?: string | undefined;
  maxLabelKey?: string | undefined;
  step?: number | undefined;
  min?: number | string | undefined;
  max?: number | string | undefined;
  isMoney?: boolean | undefined;
  money?: boolean | undefined;
}

export type FilterDef<Fields extends string = string> =
  | TextFilterDef<Fields>
  | SelectFilterDef<Fields>
  | DateRangeFilterDef<Fields>
  | NumberRangeFilterDef<Fields>
  | MoneyRangeFilterDef<Fields>;

export interface FilterBarProps<Fields extends string = string> {
  filters: readonly FilterDef<Fields>[];
  values?: FilterValues<Fields> | undefined;
  defaultValue?: FilterValues<Fields> | undefined;
  onChange?: ((values: FilterValues<Fields>) => void) | undefined;
  debounceMs?: number | undefined;
  className?: string | undefined;
  showActiveChips?: boolean | undefined;
  showClearAll?: boolean | undefined;
  showActiveCount?: boolean | undefined;
  ariaLabel?: string | undefined;
  ariaLabelKey?: string | undefined;
  isMobile?: boolean | undefined;
  mobileDrawerOpen?: boolean | undefined;
  onMobileDrawerOpenChange?: ((open: boolean) => void) | undefined;
}
