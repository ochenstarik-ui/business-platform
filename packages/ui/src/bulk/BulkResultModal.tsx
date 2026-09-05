import React, { useEffect } from 'react';
import { t } from '@krona/config/i18n';
import type { BulkActionResult } from './types.js';

export interface BulkResultModalProps<TId = string | number> {
  open: boolean;
  result: BulkActionResult<TId> | null;
  onClose: () => void;
  onRetryFailed?: ((failedIds: TId[]) => void) | undefined;
  className?: string | undefined;
}

export function BulkResultModal<TId = string | number>({
  open,
  result,
  onClose,
  onRetryFailed,
  className = '',
}: BulkResultModalProps<TId>): React.JSX.Element | null {
  useEffect(() => {
    if (typeof window === 'undefined' || !open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open || !result) return null;

  const hasFailures = result.failed > 0;
  const isPartial = hasFailures && result.succeeded > 0;
  const title = isPartial
    ? t('bulk.partialSuccessTitle')
    : hasFailures
      ? t('bulk.failureMessage', { count: result.failed })
      : t('bulk.successTitle');

  const failedIds = result.failedIds || result.errors?.map((e) => e.id) || [];

  return (
    <div
      className="krona-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="krona-bulk-result-title"
        className={`krona-modal ${className}`.trim()}
        style={{ maxWidth: '520px', width: '100%' }}
      >
        <div className="krona-modal-header">
          <h2 id="krona-bulk-result-title" className="krona-modal-title">
            {title}
          </h2>
        </div>

        <div className="krona-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--krona-space-3, 12px)' }}>
          {result.aborted && (
            <div
              role="alert"
              className="krona-alert krona-alert--warning"
              style={{ marginBottom: 'var(--krona-space-2, 8px)' }}
            >
              {t('bulk.abortedMessage', {
                processed: result.succeeded + result.failed,
                total: result.total,
              })}
            </div>
          )}

          <div style={{ display: 'flex', gap: 'var(--krona-space-4, 16px)' }}>
            <div style={{ flex: 1, padding: 'var(--krona-space-3, 12px)', borderRadius: 'var(--krona-radius-md, 6px)', border: '1px solid var(--krona-border-subtle)', backgroundColor: 'var(--krona-surface-muted)' }}>
              <div style={{ fontSize: 'var(--krona-font-size-xs, 12px)', color: 'var(--krona-text-muted)' }}>
                {t('bulk.successMessage', { count: result.succeeded })}
              </div>
              <div style={{ fontSize: 'var(--krona-font-size-xl, 20px)', fontWeight: 'var(--krona-font-weight-semibold, 600)', color: 'var(--krona-success)' }}>
                {result.succeeded}
              </div>
            </div>

            <div style={{ flex: 1, padding: 'var(--krona-space-3, 12px)', borderRadius: 'var(--krona-radius-md, 6px)', border: '1px solid var(--krona-border-subtle)', backgroundColor: 'var(--krona-surface-muted)' }}>
              <div style={{ fontSize: 'var(--krona-font-size-xs, 12px)', color: 'var(--krona-text-muted)' }}>
                {t('bulk.failureMessage', { count: result.failed })}
              </div>
              <div style={{ fontSize: 'var(--krona-font-size-xl, 20px)', fontWeight: 'var(--krona-font-weight-semibold, 600)', color: hasFailures ? 'var(--krona-danger)' : 'var(--krona-text-muted)' }}>
                {result.failed}
              </div>
            </div>
          </div>

          {result.errors && result.errors.length > 0 && (
            <div style={{ marginTop: 'var(--krona-space-2, 8px)' }}>
              <h4 style={{ margin: '0 0 var(--krona-space-2, 8px) 0', fontSize: 'var(--krona-font-size-sm, 14px)' }}>
                {t('bulk.errorDetails')}
              </h4>
              <div
                style={{
                  maxHeight: '180px',
                  overflowY: 'auto',
                  border: '1px solid var(--krona-border-subtle)',
                  borderRadius: 'var(--krona-radius-md, 6px)',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--krona-font-size-xs, 12px)' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--krona-border-subtle)', backgroundColor: 'var(--krona-surface-muted)', textAlign: 'left' }}>
                      <th style={{ padding: 'var(--krona-space-2, 8px)' }}>{t('bulk.item')}</th>
                      <th style={{ padding: 'var(--krona-space-2, 8px)' }}>{t('bulk.reason')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.errors.map((err, idx) => (
                      <tr key={`${String(err.id)}-${idx}`} style={{ borderBottom: '1px solid var(--krona-border-subtle)' }}>
                        <td style={{ padding: 'var(--krona-space-2, 8px)', fontFamily: 'monospace' }}>{String(err.id)}</td>
                        <td style={{ padding: 'var(--krona-space-2, 8px)', color: 'var(--krona-danger)' }}>
                          {err.message || err.code || t('bulk.reason')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="krona-modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--krona-space-3, 12px)' }}>
          {hasFailures && onRetryFailed && failedIds.length > 0 && (
            <button
              type="button"
              className="krona-btn krona-btn--primary krona-btn--md"
              onClick={() => {
                onClose();
                onRetryFailed(failedIds);
              }}
            >
              {t('bulk.retryFailed', { count: failedIds.length })}
            </button>
          )}

          <button
            type="button"
            className="krona-btn krona-btn--secondary krona-btn--md"
            onClick={onClose}
          >
            {t('bulk.dismiss')}
          </button>
        </div>
      </div>
    </div>
  );
}
