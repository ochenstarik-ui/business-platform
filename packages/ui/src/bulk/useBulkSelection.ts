import { useCallback, useMemo, useState } from 'react';
import type { BulkSelection, BulkSelectionScope } from './types.js';

export interface UseBulkSelectionOptions {
  initialScope?: BulkSelectionScope | undefined;
  totalFilteredCount?: number | undefined;
}

export function useBulkSelection<TId = string | number>(
  options?: UseBulkSelectionOptions,
) {
  const [selectedIds, setSelectedIds] = useState<Set<TId>>(new Set());
  const [scope, setScope] = useState<BulkSelectionScope>(options?.initialScope ?? 'page');

  const select = useCallback((id: TId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const deselect = useCallback((id: TId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const toggle = useCallback((id: TId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const selectAll = useCallback((ids: readonly TId[]) => {
    setSelectedIds(new Set(ids));
    setScope('page');
  }, []);

  const selectAllFiltered = useCallback(() => {
    setScope('filtered');
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setScope('page');
  }, []);

  const selection = useMemo<BulkSelection<TId>>(
    () => ({
      scope,
      selectedIds,
      pageCount: selectedIds.size,
      totalFilteredCount: options?.totalFilteredCount,
    }),
    [options?.totalFilteredCount, scope, selectedIds],
  );

  return {
    selection,
    scope,
    setScope,
    selectedIds,
    setSelectedIds,
    select,
    deselect,
    toggle,
    selectAll,
    selectAllFiltered,
    clearSelection,
    isSelected: useCallback((id: TId) => selectedIds.has(id), [selectedIds]),
  };
}
