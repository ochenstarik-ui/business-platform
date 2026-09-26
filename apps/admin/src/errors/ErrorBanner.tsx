import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@krona/ui';
import { getHumanError, formatSkippedNotice } from './human-error.js';
import type { SkippedRowInfo } from './types.js';

const ERROR_BANNER_STYLE: React.CSSProperties = {
  padding: '12px 16px',
  borderRadius: '6px',
  backgroundColor: 'var(--krona-bg-error, #FDF2F2)',
  border: '1px solid var(--krona-border-error, #F8B4B4)',
  color: 'var(--krona-text-error, #9B1C1C)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
};

const SKIPPED_NOTICE_STYLE: React.CSSProperties = {
  padding: '10px 16px',
  marginBottom: '16px',
  borderRadius: '6px',
  backgroundColor: 'var(--krona-bg-warning, #FFFBEB)',
  border: '1px solid var(--krona-border-warning, #FDE68A)',
  color: 'var(--krona-text-warning, #92400E)',
  fontSize: '13px',
  display: 'flex',
  alignItems: 'center',
  gap: '8px',
};

export interface ErrorBannerProps {
  testId?: string;
  title?: string;
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorBanner({
  testId = 'error-banner',
  title,
  error,
  onRetry,
  retryLabel,
  className = '',
}: ErrorBannerProps): React.JSX.Element {
  void testId;
  void title;
  void error;
  void onRetry;
  void retryLabel;
  void className;
  throw new Error('Not implemented');
}

export interface SkippedRecordsNoticeProps {
  testId?: string | undefined;
  shown: number;
  total?: number | undefined;
  skippedCount: number;
  skippedReasons?: readonly SkippedRowInfo[] | undefined;
  className?: string | undefined;
}

export function SkippedRecordsNotice({
  testId = 'skipped-records-notice',
  shown,
  total,
  skippedCount,
  skippedReasons,
  className = '',
}: SkippedRecordsNoticeProps): React.JSX.Element | null {
  if (!skippedCount || skippedCount <= 0) return null;

  const text = formatSkippedNotice({ shown, total, skippedCount, skippedReasons });
  if (!text) return null;

  return (
    <div
      data-testid={testId}
      role="status"
      className={`krona-skipped-notice ${className}`.trim()}
      style={SKIPPED_NOTICE_STYLE}
    >
      <span>{text}</span>
    </div>
  );
}
