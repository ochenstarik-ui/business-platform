import type React from 'react';
import type { CellContext, ColumnAlign, ColumnDef, HeaderContext } from './types.js';

export function createColumnHelper<T, SortableFields extends string = string>() {
  return {
    accessor: <K extends keyof T>(
      accessorKey: K,
      column: {
        id?: string;
        header?: React.ReactNode | ((context: HeaderContext<T, SortableFields>) => React.ReactNode);
        headerKey?: string;
        cell?: (context: CellContext<T, SortableFields>) => React.ReactNode;
        width?: string | number;
        minWidth?: string | number;
        maxWidth?: string | number;
        align?: ColumnAlign;
        className?: string;
      } & (
        | { sortable?: false; sortField?: never }
        | { sortable: true; sortField: SortableFields }
      ),
    ): ColumnDef<T, SortableFields> => {
      const id = column.id ?? String(accessorKey);
      if (column.sortable) {
        return {
          id,
          accessorKey,
          header: column.header,
          headerKey: column.headerKey,
          cell: column.cell,
          width: column.width,
          minWidth: column.minWidth,
          maxWidth: column.maxWidth,
          align: column.align,
          className: column.className,
          sortable: true,
          sortField: column.sortField,
        };
      }
      return {
        id,
        accessorKey,
        header: column.header,
        headerKey: column.headerKey,
        cell: column.cell,
        width: column.width,
        minWidth: column.minWidth,
        maxWidth: column.maxWidth,
        align: column.align,
        className: column.className,
        sortable: false,
      };
    },

    display: (column: {
      id: string;
      header?: React.ReactNode | ((context: HeaderContext<T, SortableFields>) => React.ReactNode);
      headerKey?: string;
      cell?: (context: CellContext<T, SortableFields>) => React.ReactNode;
      width?: string | number;
      minWidth?: string | number;
      maxWidth?: string | number;
      align?: ColumnAlign;
      className?: string;
    }): ColumnDef<T, SortableFields> => {
      return {
        ...column,
        sortable: false,
      };
    },
  };
}
