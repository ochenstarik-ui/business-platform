import React, { useCallback, useId, useMemo, useState } from 'react';
import { t } from '@krona/config/i18n';
import type { Cursor, Page, SortSpec } from '@krona/core';
import type { ColumnDef, DataTableProps, RowId } from '../table/types.js';
import { Button } from './Button.js';
import { Checkbox } from './Checkbox.js';
import { EmptyState } from './EmptyState.js';
import { ErrorState } from './ErrorState.js';
import { Skeleton } from './Skeleton.js';
import { DEFAULT_EMPTY_PLACEHOLDER } from '../value/formatters.js';

function isPageObject<T>(d: unknown): d is Page<T> {
  return Boolean(d && typeof d === 'object' && 'items' in d && Array.isArray((d as Page<T>).items));
}

export function DataTable<T, SortableFields extends string = string>({
  columns,
  data,
  page,
  nextCursor,
  hasMore,
  onLoadMore,
  isFetchingNextPage = false,
  sort,
  onSortChange,
  onSort,
  getRowId,
  selectable = false,
  selectedRowIds,
  onSelectionChange,
  isRowSelectable,
  isLoading = false,
  loadingRowCount = 5,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyIcon,
  emptyAction,
  caption,
  captionKey,
  className = '',
  containerClassName = '',
  striped = false,
  hoverable = true,
  compact = false,
  stickyHeader = false,
  onRowClick,
  renderSubRow,
  footer,
  responsive = 'cards',
}: DataTableProps<T, SortableFields>): React.JSX.Element {
  const tableInstanceId = useId();
  const [sortAnnouncement, setSortAnnouncement] = useState<string>('');

  const triggerSortChange = onSortChange ?? onSort;

  // Resolve items from either page or data
  const items: readonly T[] = useMemo(() => {
    if (page) return page.items;
    if (isPageObject<T>(data)) return data.items;
    if (Array.isArray(data)) return data;
    return [];
  }, [data, page]);

  // Resolve next cursor and hasMore
  const resolvedNextCursor: Cursor | null = useMemo(() => {
    if (nextCursor !== undefined) return nextCursor;
    if (page) return page.nextCursor;
    if (isPageObject<T>(data)) return data.nextCursor;
    return null;
  }, [nextCursor, page, data]);

  const resolvedHasMore: boolean = useMemo(() => {
    if (hasMore !== undefined) return hasMore;
    if (page) return page.hasMore;
    if (isPageObject<T>(data)) return data.hasMore;
    return Boolean(resolvedNextCursor);
  }, [hasMore, page, data, resolvedNextCursor]);

  // Resolve unique row IDs
  const resolveRowId = useCallback(
    (item: T, index: number): RowId => {
      if (getRowId) return getRowId(item, index);
      if (item && typeof item === 'object' && 'id' in item) {
        const idVal = (item as { id: unknown }).id;
        if (typeof idVal === 'string' || typeof idVal === 'number') {
          return idVal;
        }
      }
      return index;
    },
    [getRowId],
  );

  // Selection management
  const selectedSet: Set<RowId> = useMemo(() => {
    if (!selectedRowIds) return new Set<RowId>();
    return selectedRowIds instanceof Set ? selectedRowIds : new Set(selectedRowIds);
  }, [selectedRowIds]);

  const selectableRows = useMemo(() => {
    return items
      .map((row, index) => ({
        row,
        index,
        id: resolveRowId(row, index),
        selectable: isRowSelectable ? isRowSelectable(row, index) : true,
      }))
      .filter((r) => r.selectable);
  }, [items, resolveRowId, isRowSelectable]);

  const selectableRowIds = useMemo(() => selectableRows.map((r) => r.id), [selectableRows]);

  const selectedCount = useMemo(() => {
    return selectableRowIds.filter((id) => selectedSet.has(id)).length;
  }, [selectableRowIds, selectedSet]);

  const isAllSelected = selectableRowIds.length > 0 && selectedCount === selectableRowIds.length;
  const isPartiallySelected = selectedCount > 0 && selectedCount < selectableRowIds.length;

  const handleToggleAll = useCallback(() => {
    if (!onSelectionChange) return;
    const next = new Set(selectedSet);
    if (isAllSelected) {
      for (const id of selectableRowIds) {
        next.delete(id);
      }
    } else {
      for (const id of selectableRowIds) {
        next.add(id);
      }
    }
    onSelectionChange(next);
  }, [isAllSelected, onSelectionChange, selectedSet, selectableRowIds]);

  const handleToggleRow = useCallback(
    (id: RowId) => {
      if (!onSelectionChange) return;
      const next = new Set(selectedSet);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      onSelectionChange(next);
    },
    [onSelectionChange, selectedSet],
  );

  // Header helpers
  const getHeaderTitle = useCallback((col: ColumnDef<T, SortableFields>): string => {
    if (col.headerKey) return t(col.headerKey);
    if (typeof col.header === 'string') return col.header;
    return col.id;
  }, []);

  const renderHeaderContent = useCallback(
    (col: ColumnDef<T, SortableFields>) => {
      if (col.headerKey) return t(col.headerKey);
      if (typeof col.header === 'function') {
        return col.header({ column: col, sort: sort ?? null });
      }
      if (col.header !== undefined) return col.header;
      return col.id;
    },
    [sort],
  );

  // Sorting cycle: none -> asc -> desc -> none
  const handleSort = useCallback(
    (column: ColumnDef<T, SortableFields>) => {
      if (!column.sortable || !column.sortField || !triggerSortChange) return;

      const sortField = column.sortField;
      const colTitle = getHeaderTitle(column);

      let nextSort: SortSpec<SortableFields> | null;

      if (sort?.field !== sortField) {
        nextSort = { field: sortField, direction: 'asc' };
        setSortAnnouncement(
          t('table.sortAnnouncement', {
            field: colTitle,
            direction: t('table.sortAsc'),
          }),
        );
      } else if (sort.direction === 'asc') {
        nextSort = { field: sortField, direction: 'desc' };
        setSortAnnouncement(
          t('table.sortAnnouncement', {
            field: colTitle,
            direction: t('table.sortDesc'),
          }),
        );
      } else {
        nextSort = null;
        setSortAnnouncement(
          t('table.sortAnnouncementNone', {
            field: colTitle,
          }),
        );
      }

      triggerSortChange(nextSort);
    },
    [getHeaderTitle, sort, triggerSortChange],
  );

  // Cell rendering
  const renderCellContent = useCallback(
    (col: ColumnDef<T, SortableFields>, row: T, index: number) => {
      const value =
        col.accessorKey !== undefined
          ? typeof col.accessorKey === 'function'
            ? col.accessorKey(row)
            : (row as Record<string, unknown>)[col.accessorKey as string]
          : undefined;

      if (col.cell) {
        return col.cell({ row, index, column: col, value });
      }

      if (value === null || value === undefined) {
        return DEFAULT_EMPTY_PLACEHOLDER;
      }

      if (typeof value === 'object') {
        return JSON.stringify(value);
      }

      return String(value);
    },
    [],
  );

  const totalColumns = columns.length + (selectable ? 1 : 0);

  const displayCaption = captionKey ? t(captionKey) : caption;

  const containerClasses = ['krona-table-container', containerClassName].filter(Boolean).join(' ');

  const tableClasses = [
    'krona-table',
    striped ? 'krona-table--striped' : '',
    hoverable ? 'krona-table--hoverable' : '',
    compact ? 'krona-table--compact' : '',
    stickyHeader ? 'krona-table--sticky' : '',
    isLoading ? 'krona-table--loading' : '',
    responsive === 'cards' || responsive === true ? 'krona-table--responsive-cards' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={containerClasses}>
      {/* Live region for screen readers announcing sort changes */}
      <div role="status" aria-live="polite" aria-atomic="true" className="krona-sr-only">
        {sortAnnouncement}
      </div>

      <div className="krona-table-wrapper">
        <table
          className={tableClasses}
          aria-busy={isLoading}
          aria-colcount={totalColumns}
          aria-rowcount={items.length}
        >
          {displayCaption && <caption className="krona-table-caption">{displayCaption}</caption>}

          <thead className="krona-table-head">
            <tr className="krona-table-row krona-table-row--header">
              {selectable && (
                <th
                  scope="col"
                  className="krona-table-th krona-table-th--select"
                  style={{ width: '48px', minWidth: '48px', maxWidth: '48px', textAlign: 'center' }}
                >
                  <Checkbox
                    checked={isAllSelected}
                    indeterminate={isPartiallySelected}
                    aria-label={t('table.selectAll')}
                    onChange={handleToggleAll}
                    disabled={isLoading || selectableRowIds.length === 0}
                  />
                </th>
              )}

              {columns.map((col) => {
                const isSortActive = col.sortable && sort?.field === col.sortField;
                const ariaSort: 'ascending' | 'descending' | 'none' | undefined = col.sortable
                  ? isSortActive
                    ? sort.direction === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;

                const headerId = `krona-th-${tableInstanceId}-${col.id}`;

                const thClasses = [
                  'krona-table-th',
                  col.align ? `krona-table-th--align-${col.align}` : 'krona-table-th--align-left',
                  col.sortable ? 'krona-table-th--sortable' : '',
                  isSortActive ? 'krona-table-th--sorted' : '',
                  col.className || '',
                ]
                  .filter(Boolean)
                  .join(' ');

                const colStyle: React.CSSProperties = {
                  width: col.width,
                  minWidth: col.minWidth,
                  maxWidth: col.maxWidth,
                  textAlign: col.align || 'left',
                };

                return (
                  <th
                    key={col.id}
                    id={headerId}
                    scope="col"
                    aria-sort={ariaSort}
                    className={thClasses}
                    style={colStyle}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        className="krona-table-sort-btn"
                        onClick={() => handleSort(col)}
                        aria-label={`${getHeaderTitle(col)}: ${t('table.sortAction')}`}
                      >
                        <span className="krona-table-th-text">{renderHeaderContent(col)}</span>
                        <span className="krona-table-sort-indicator" aria-hidden="true">
                          {isSortActive ? (sort.direction === 'asc' ? ' ▲' : ' ▼') : ' ↕'}
                        </span>
                      </button>
                    ) : (
                      <span className="krona-table-th-text">{renderHeaderContent(col)}</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="krona-table-body">
            {/* Loading state: skeleton placeholder rows */}
            {isLoading && items.length === 0 && (
              <>
                {Array.from({ length: loadingRowCount }).map((_, rIdx) => (
                  <tr
                    key={`skeleton-row-${rIdx}`}
                    className="krona-table-row krona-table-row--skeleton"
                    aria-hidden="true"
                  >
                    {selectable && (
                      <td
                        className="krona-table-cell krona-table-cell--select"
                        style={{ textAlign: 'center' }}
                      >
                        <Skeleton variant="rectangular" width="16px" height="16px" />
                      </td>
                    )}
                    {columns.map((col) => (
                      <td
                        key={`skeleton-cell-${rIdx}-${col.id}`}
                        className={`krona-table-cell ${
                          col.align ? `krona-table-cell--align-${col.align}` : ''
                        }`}
                        style={{ width: col.width, minWidth: col.minWidth, maxWidth: col.maxWidth }}
                      >
                        <Skeleton variant="text" width="75%" height="18px" />
                      </td>
                    ))}
                  </tr>
                ))}
              </>
            )}

            {/* Error state */}
            {!isLoading && error && (
              <tr className="krona-table-row krona-table-row--error">
                <td colSpan={totalColumns} className="krona-table-cell krona-table-cell--state">
                  <ErrorState
                    title={t('table.error')}
                    message={typeof error === 'string' ? error : error.message}
                    {...(onRetry ? { onRetry } : {})}
                    retryLabel={t('table.retry')}
                  />
                </td>
              </tr>
            )}

            {/* Empty state */}
            {!isLoading && !error && items.length === 0 && (
              <tr className="krona-table-row krona-table-row--empty">
                <td colSpan={totalColumns} className="krona-table-cell krona-table-cell--state">
                  <EmptyState
                    title={emptyTitle ?? t('table.empty')}
                    description={emptyDescription ?? t('table.emptyDescription')}
                    icon={emptyIcon}
                    action={emptyAction}
                  />
                </td>
              </tr>
            )}

            {/* Data rows */}
            {(!isLoading || items.length > 0) &&
              !error &&
              items.map((row, index) => {
                const rowId = resolveRowId(row, index);
                const isSelected = selectedSet.has(rowId);
                const isSelectable = isRowSelectable ? isRowSelectable(row, index) : true;

                const rowClasses = [
                  'krona-table-row',
                  isSelected ? 'krona-table-row--selected' : '',
                  onRowClick ? 'krona-table-row--clickable' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <React.Fragment key={rowId}>
                    <tr
                      className={rowClasses}
                      aria-selected={selectable ? isSelected : undefined}
                      onClick={onRowClick ? () => onRowClick(row, index) : undefined}
                    >
                      {selectable && (
                        <td
                          className="krona-table-cell krona-table-cell--select"
                          style={{ textAlign: 'center' }}
                        >
                          <Checkbox
                            checked={isSelected}
                            disabled={!isSelectable}
                            aria-label={`${t('table.selectRow')} ${rowId}`}
                            onChange={() => handleToggleRow(rowId)}
                          />
                        </td>
                      )}

                      {columns.map((col) => {
                        const cellClasses = [
                          'krona-table-cell',
                          col.align
                            ? `krona-table-cell--align-${col.align}`
                            : 'krona-table-cell--align-left',
                          col.className || '',
                        ]
                          .filter(Boolean)
                          .join(' ');

                        const colStyle: React.CSSProperties = {
                          width: col.width,
                          minWidth: col.minWidth,
                          maxWidth: col.maxWidth,
                          textAlign: col.align || 'left',
                        };

                        const headerId = `krona-th-${tableInstanceId}-${col.id}`;
                        const headerTitle = getHeaderTitle(col);

                        return (
                          <td
                            key={col.id}
                            headers={headerId}
                            data-label={headerTitle}
                            className={cellClasses}
                            style={colStyle}
                          >
                            <span className="krona-table-cell-label" aria-hidden="true">
                              {headerTitle}
                            </span>
                            <span className="krona-table-cell-value">
                              {renderCellContent(col, row, index)}
                            </span>
                          </td>
                        );
                      })}
                    </tr>

                    {renderSubRow && (
                      <tr className="krona-table-row krona-table-row--subrow">
                        <td colSpan={totalColumns} className="krona-table-cell krona-table-cell--subrow">
                          {renderSubRow(row, index)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}

            {/* In-table loading row when fetching next page */}
            {isFetchingNextPage && items.length > 0 && (
              <tr
                className="krona-table-row krona-table-row--loading-more"
                aria-hidden="true"
              >
                <td colSpan={totalColumns} className="krona-table-cell krona-table-cell--loading-more">
                  <Skeleton variant="text" width="100%" height="24px" animation="wave" />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination & Footer section */}
      {(resolvedHasMore || selectedCount > 0 || footer) && (
        <div className="krona-table-footer">
          <div className="krona-table-footer-info">
            {selectable && selectedCount > 0 && (
              <span className="krona-table-selected-count">
                {t('table.rowsSelected', { count: selectedCount })}
              </span>
            )}
            {footer}
          </div>

          {resolvedHasMore && onLoadMore && (
            <div className="krona-table-pagination-cursor">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => resolvedNextCursor && onLoadMore(resolvedNextCursor)}
                loading={isFetchingNextPage}
                disabled={isFetchingNextPage || !resolvedNextCursor}
                aria-label={t('table.loadMore')}
              >
                {isFetchingNextPage ? t('table.loadingMore') : t('table.loadMore')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
