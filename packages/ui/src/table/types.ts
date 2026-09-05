import type React from 'react';
import type { Cursor, Page, SortDirection, SortSpec } from '@krona/core';

export type { Cursor, Page, SortDirection, SortSpec };

export type ColumnAlign = 'left' | 'center' | 'right';

export interface HeaderContext<T, SortableFields extends string = string> {
  column: ColumnDef<T, SortableFields>;
  sort: SortSpec<SortableFields> | null;
}

export interface CellContext<T, SortableFields extends string = string> {
  row: T;
  index: number;
  column: ColumnDef<T, SortableFields>;
  value: unknown;
}

export type BaseColumnDef<T, SortableFields extends string = string> = {
  id: string;
  header?: React.ReactNode | ((context: HeaderContext<T, SortableFields>) => React.ReactNode) | undefined;
  headerKey?: string | undefined;
  accessorKey?: keyof T | ((row: T) => unknown) | undefined;
  cell?: ((context: CellContext<T, SortableFields>) => React.ReactNode) | undefined;
  width?: string | number | undefined;
  minWidth?: string | number | undefined;
  maxWidth?: string | number | undefined;
  align?: ColumnAlign | undefined;
  className?: string | undefined;
};

export type ColumnDef<T, SortableFields extends string = string> = BaseColumnDef<T, SortableFields> &
  (
    | {
        sortable?: false | undefined;
        sortField?: never;
      }
    | {
        sortable: true;
        sortField: SortableFields;
      }
  );

export type RowId = string | number;

export interface DataTableProps<T, SortableFields extends string = string> {
  columns: readonly ColumnDef<T, SortableFields>[];

  // Data & Cursor pagination
  data?: readonly T[] | Page<T> | undefined;
  page?: Page<T> | undefined;
  nextCursor?: Cursor | null | undefined;
  hasMore?: boolean | undefined;
  onLoadMore?: ((cursor: Cursor) => void | Promise<void>) | undefined;
  isFetchingNextPage?: boolean | undefined;

  // Sorting
  sort?: SortSpec<SortableFields> | null | undefined;
  onSortChange?: ((sort: SortSpec<SortableFields> | null) => void) | undefined;
  onSort?: ((sort: SortSpec<SortableFields> | null) => void) | undefined;

  // Row identification
  getRowId?: ((row: T, index: number) => RowId) | undefined;

  // Row selection
  selectable?: boolean | undefined;
  selectedRowIds?: Set<RowId> | readonly RowId[] | undefined;
  onSelectionChange?: ((selectedIds: Set<RowId>) => void) | undefined;
  isRowSelectable?: ((row: T, index: number) => boolean) | undefined;

  // States
  isLoading?: boolean | undefined;
  loadingRowCount?: number | undefined;
  error?: Error | string | null | undefined;
  onRetry?: (() => void) | undefined;

  // Empty state customisation
  emptyTitle?: React.ReactNode | undefined;
  emptyDescription?: React.ReactNode | undefined;
  emptyIcon?: React.ReactNode | undefined;
  emptyAction?: React.ReactNode | undefined;

  // Layout and accessibility
  caption?: React.ReactNode | undefined;
  captionKey?: string | undefined;
  className?: string | undefined;
  containerClassName?: string | undefined;
  striped?: boolean | undefined;
  hoverable?: boolean | undefined;
  compact?: boolean | undefined;
  stickyHeader?: boolean | undefined;
  onRowClick?: ((row: T, index: number) => void) | undefined;
  renderSubRow?: ((row: T, index: number) => React.ReactNode) | undefined;
  footer?: React.ReactNode | undefined;
  responsive?: 'cards' | 'scroll' | boolean | undefined;
}
