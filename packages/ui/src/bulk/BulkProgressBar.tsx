import React from 'react';
import { t } from '@krona/config/i18n';

export interface BulkProgressBarProps {
  processed: number;
  total: number;
  message?: string | undefined;
  onCancel?: (() => void) | undefined;
  className?: string | undefined;
}

export function BulkProgressBar({
  processed,
  total,
  message,
  onCancel,
  className = '',
}: BulkProgressBarProps): React.JSX.Element {
  const percentage = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;

  return (
    <div
      className={`krona-bulk-progress ${className}`.trim()}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--krona-space-2, 8px)',
        width: '100%',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 'var(--krona-font-size-sm, 14px)',
        }}
      >
        <span style={{ fontWeight: 'var(--krona-font-weight-medium, 500)' }}>
          {message || t('bulk.progress', { processed, total, percentage })}
        </span>

        {onCancel && (
          <button
            type="button"
            className="krona-btn krona-btn--tertiary krona-btn--sm"
            onClick={onCancel}
          >
            {t('bulk.cancelOperation')}
          </button>
        )}
      </div>

      <div
        role="progressbar"
        aria-valuenow={percentage}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{
          width: '100%',
          height: '6px',
          borderRadius: 'var(--krona-radius-full, 9999px)',
          backgroundColor: 'var(--krona-surface-muted)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${percentage}%`,
            height: '100%',
            backgroundColor: 'var(--krona-green)',
            transition: 'width 200ms ease-in-out',
          }}
        />
      </div>
    </div>
  );
}
