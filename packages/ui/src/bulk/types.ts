import type React from 'react';
import type { RowId } from '../table/types.js';

export type BulkSelectionScope = 'page' | 'filtered';

export interface BulkSelection<TId = RowId> {
  scope: BulkSelectionScope;
  pageCount: number;
  totalFilteredCount?: number | undefined;
  selectedIds: Set<TId> | readonly TId[];
  excludedIds?: Set<TId> | readonly TId[] | undefined;
}

export interface BulkItemError<TId = RowId> {
  id: TId;
  code?: string | undefined;
  message?: string | undefined;
}

export interface BulkActionResult<TId = RowId> {
  total: number;
  succeeded: number;
  failed: number;
  errors?: BulkItemError<TId>[] | undefined;
  failedIds?: TId[] | undefined;
  aborted?: boolean | undefined;
}

export interface BulkProgressReport {
  processed: number;
  total: number;
  message?: string | undefined;
}

export interface BulkActionContext<TId = RowId> {
  scope: BulkSelectionScope;
  count: number;
  selectedIds: readonly TId[];
  excludedIds?: readonly TId[] | undefined;
  signal: AbortSignal;
  reportProgress: (report: BulkProgressReport) => void;
}

export interface BulkActionDef<TId = RowId> {
  id: string;
  label?: React.ReactNode | undefined;
  labelKey?: string | undefined;
  icon?: React.ReactNode | undefined;
  variant?: 'primary' | 'secondary' | 'tertiary' | 'danger' | undefined;
  destructive?: boolean | undefined;
  disabled?: boolean | undefined;
  disabledReason?: string | undefined;
  disabledReasonKey?: string | undefined;
  confirmTitle?: string | undefined;
  confirmTitleKey?: string | undefined;
  confirmMessage?: string | ((count: number, scope: BulkSelectionScope) => string) | undefined;
  confirmMessageKey?: string | undefined;
  handler: (context: BulkActionContext<TId>) => Promise<BulkActionResult<TId> | void> | BulkActionResult<TId> | void;
}

export interface BulkActionBarProps<TId = RowId> {
  selection: BulkSelection<TId>;
  actions: readonly BulkActionDef<TId>[];
  onScopeChange?: ((scope: BulkSelectionScope) => void) | undefined;
  onClearSelection?: (() => void) | undefined;
  onActionComplete?: ((result: BulkActionResult<TId>, action: BulkActionDef<TId>) => void) | undefined;
  onActionError?: ((error: unknown, action: BulkActionDef<TId>) => void) | undefined;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  ariaLabel?: string | undefined;
}
