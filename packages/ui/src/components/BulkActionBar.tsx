import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { t } from '@krona/config/i18n';
import type {
  BulkActionBarProps,
  BulkActionContext,
  BulkActionDef,
  BulkActionResult,
  BulkProgressReport,
  BulkSelectionScope,
} from '../bulk/types.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { BulkProgressBar } from '../bulk/BulkProgressBar.js';
import { BulkResultModal } from '../bulk/BulkResultModal.js';

export function BulkActionBar<TId = string | number>({
  selection,
  actions,
  onScopeChange,
  onClearSelection,
  onActionComplete,
  onActionError,
  className = '',
  style,
  ariaLabel,
}: BulkActionBarProps<TId>): React.JSX.Element | null {
  const componentId = useId();

  // Dialog & execution states
  const [confirmAction, setConfirmAction] = useState<BulkActionDef<TId> | null>(null);
  const [inProgressAction, setInProgressAction] = useState<BulkActionDef<TId> | null>(null);
  const [progress, setProgress] = useState<BulkProgressReport>({ processed: 0, total: 0 });
  const [lastResult, setLastResult] = useState<BulkActionResult<TId> | null>(null);
  const [resultModalOpen, setResultModalOpen] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Calculate selected counts
  const rawSelectedList = useMemo<TId[]>(() => {
    if (Array.isArray(selection.selectedIds)) {
      return [...selection.selectedIds];
    }
    return Array.from(selection.selectedIds);
  }, [selection.selectedIds]);

  const rawExcludedList = useMemo<TId[]>(() => {
    if (!selection.excludedIds) return [];
    if (Array.isArray(selection.excludedIds)) {
      return [...selection.excludedIds];
    }
    return Array.from(selection.excludedIds);
  }, [selection.excludedIds]);

  const pageCount = rawSelectedList.length > 0 ? rawSelectedList.length : selection.pageCount;
  const isFilteredScope = selection.scope === 'filtered';
  const totalFilteredCount = selection.totalFilteredCount ?? pageCount;
  const effectiveCount = isFilteredScope ? totalFilteredCount : pageCount;

  const isSelectionEmpty = effectiveCount === 0;

  // Execute an action
  const executeAction = useCallback(
    async (action: BulkActionDef<TId>, overrideIds?: TId[]) => {
      const targetIds = overrideIds ?? rawSelectedList;
      const targetCount = overrideIds ? overrideIds.length : effectiveCount;
      const targetScope: BulkSelectionScope = overrideIds ? 'page' : selection.scope;

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setInProgressAction(action);
      setProgress({ processed: 0, total: targetCount });

      const context: BulkActionContext<TId> = {
        scope: targetScope,
        count: targetCount,
        selectedIds: targetIds,
        excludedIds: rawExcludedList,
        signal: controller.signal,
        reportProgress: (report) => {
          setProgress(report);
        },
      };

      try {
        const res = await action.handler(context);
        const result: BulkActionResult<TId> = res ?? {
          total: targetCount,
          succeeded: targetCount,
          failed: 0,
        };

        setInProgressAction(null);
        abortControllerRef.current = null;
        setLastResult(result);

        onActionComplete?.(result, action);

        // If there are failures or it was aborted, display the result modal
        if (result.failed > 0 || result.aborted) {
          setResultModalOpen(true);
        }
      } catch (err) {
        setInProgressAction(null);
        abortControllerRef.current = null;
        onActionError?.(err, action);
      }
    },
    [effectiveCount, onActionComplete, onActionError, rawExcludedList, rawSelectedList, selection.scope],
  );

  const handleActionClick = (action: BulkActionDef<TId>) => {
    if (action.disabled) return;

    const needsConfirm =
      action.destructive ||
      Boolean(action.confirmTitle) ||
      Boolean(action.confirmTitleKey) ||
      Boolean(action.confirmMessage) ||
      Boolean(action.confirmMessageKey);

    if (needsConfirm) {
      setConfirmAction(action);
    } else {
      void executeAction(action);
    }
  };

  const handleConfirmAction = () => {
    if (confirmAction) {
      const action = confirmAction;
      setConfirmAction(null);
      void executeAction(action);
    }
  };

  const handleAbort = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  if (isSelectionEmpty && !inProgressAction) {
    return null;
  }

  // Confirmation dialog text resolution
  const scopeTextKey = isFilteredScope ? 'bulk.scopeFiltered' : 'bulk.scopePage';
  const resolvedScopeText = t(scopeTextKey);

  const confirmTitle = confirmAction
    ? confirmAction.confirmTitle ||
      (confirmAction.confirmTitleKey ? t(confirmAction.confirmTitleKey) : confirmAction.destructive ? t('bulk.confirmDestructiveTitle') : t('bulk.confirmTitle'))
    : '';

  const confirmMessage = confirmAction
    ? typeof confirmAction.confirmMessage === 'function'
      ? confirmAction.confirmMessage(effectiveCount, selection.scope)
      : confirmAction.confirmMessage ||
        (confirmAction.confirmMessageKey
          ? t(confirmAction.confirmMessageKey, { count: effectiveCount, scopeText: resolvedScopeText })
          : confirmAction.destructive
            ? t('bulk.confirmDestructiveMessage', { count: effectiveCount, scopeText: resolvedScopeText })
            : t('bulk.confirmMessage', { count: effectiveCount, scopeText: resolvedScopeText }))
    : '';

  return (
    <>
      <div
        id={componentId}
        role="toolbar"
        aria-label={ariaLabel || t('bulk.selectedCount', { count: effectiveCount })}
        className={`krona-bulk-action-bar ${className}`.trim()}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--krona-space-3, 12px)',
          padding: 'var(--krona-space-3, 12px) var(--krona-space-4, 16px)',
          borderRadius: 'var(--krona-radius-md, 6px)',
          border: '1px solid var(--krona-border-subtle)',
          backgroundColor: 'var(--krona-surface-muted)',
          boxShadow: 'var(--krona-shadow-sm, 0 1px 2px 0 rgba(0, 0, 0, 0.05))',
          margin: 'var(--krona-space-3, 12px) 0',
          ...style,
        }}
      >
        {inProgressAction ? (
          <BulkProgressBar
            processed={progress.processed}
            total={progress.total}
            message={progress.message}
            onCancel={handleAbort}
          />
        ) : (
          <>
            {/* Left section: selection summary & scope switch */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 'var(--krona-space-3, 12px)',
              }}
            >
              <span
                className="krona-bulk-summary"
                style={{
                  fontWeight: 'var(--krona-font-weight-semibold, 600)',
                  fontSize: 'var(--krona-font-size-sm, 14px)',
                }}
              >
                {isFilteredScope
                  ? t('bulk.selectedAllFiltered', { total: effectiveCount })
                  : t('bulk.selectedOnPage', { count: effectiveCount })}
              </span>

              {/* Offer scope upgrade to filtered if available */}
              {!isFilteredScope &&
                selection.totalFilteredCount !== undefined &&
                selection.totalFilteredCount > pageCount && (
                  <button
                    type="button"
                    className="krona-btn krona-btn--tertiary krona-btn--sm"
                    onClick={() => onScopeChange?.('filtered')}
                  >
                    {t('bulk.selectAllFiltered', { total: selection.totalFilteredCount })}
                  </button>
                )}

              {/* Clear selection button */}
              {onClearSelection && (
                <button
                  type="button"
                  className="krona-btn krona-btn--tertiary krona-btn--sm"
                  onClick={onClearSelection}
                >
                  {t('bulk.clearSelection')}
                </button>
              )}
            </div>

            {/* Right section: Action buttons */}
            <div
              className="krona-bulk-actions"
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 'var(--krona-space-2, 8px)',
              }}
            >
              {actions.map((action) => {
                const label = action.label || (action.labelKey ? t(action.labelKey) : action.id);
                const variant = action.variant || (action.destructive ? 'danger' : 'secondary');
                const disabledTitle = action.disabled
                  ? action.disabledReason || (action.disabledReasonKey ? t(action.disabledReasonKey) : t('bulk.noPermission'))
                  : undefined;

                return (
                  <button
                    key={action.id}
                    type="button"
                    disabled={action.disabled}
                    title={disabledTitle}
                    aria-disabled={action.disabled ? 'true' : undefined}
                    className={`krona-btn krona-btn--${variant} krona-btn--sm`}
                    onClick={() => handleActionClick(action)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 'var(--krona-space-1, 4px)',
                    }}
                  >
                    {action.icon && <span aria-hidden="true">{action.icon}</span>}
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Confirmation dialog for destructive/critical actions */}
      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={confirmTitle}
        message={confirmMessage}
        destructive={confirmAction?.destructive ?? false}
        onConfirm={handleConfirmAction}
        onCancel={() => setConfirmAction(null)}
      />

      {/* Result modal for partial failure and error breakdown */}
      <BulkResultModal<TId>
        open={resultModalOpen}
        result={lastResult}
        onClose={() => setResultModalOpen(false)}
        onRetryFailed={(failedIds) => {
          if (lastResult && actions.length > 0) {
            // Find the action that produced the failures, or first destructive action
            const actionToRetry =
              actions.find((a) => a.destructive) || actions[0];
            if (actionToRetry) {
              void executeAction(actionToRetry, failedIds);
            }
          }
        }}
      />
    </>
  );
}
