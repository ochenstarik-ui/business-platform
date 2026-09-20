import React from 'react';
import type { SkippedRowInfo } from './types.js';

export interface ErrorBannerProps {
  testId?: string;
  title?: string;
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorBanner(_props: ErrorBannerProps): React.JSX.Element {
  throw new Error('не реализовано');
}

export interface SkippedRecordsNoticeProps {
  testId?: string;
  shown: number;
  total?: number;
  skippedCount: number;
  skippedReasons?: readonly SkippedRowInfo[];
  className?: string;
}

export function SkippedRecordsNotice(_props: SkippedRecordsNoticeProps): React.JSX.Element {
  throw new Error('не реализовано');
}
