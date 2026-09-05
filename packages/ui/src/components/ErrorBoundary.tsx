import React, { Component } from 'react';
import { t } from '@krona/config/i18n';
import type { ErrorBoundaryProps } from '../feedback/types.js';

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    this.props.onError?.(error, errorInfo);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      const { fallback, title, titleKey, description, descriptionKey, className = '' } = this.props;

      if (typeof fallback === 'function') {
        return fallback(this.state.error || new Error('Unknown error'), this.handleReset);
      }

      if (fallback) {
        return fallback;
      }

      const resolvedTitle = title || (titleKey ? t(titleKey) : t('feedback.errorBoundary.title'));
      const resolvedDesc =
        description || (descriptionKey ? t(descriptionKey) : t('feedback.errorBoundary.description'));

      return (
        <div
          role="alert"
          className={`krona-error-boundary-fallback ${className}`.trim()}
          style={{
            padding: 'var(--krona-space-6, 24px)',
            borderRadius: 'var(--krona-radius-lg, 8px)',
            border: '1px solid var(--krona-color-border-subtle)',
            backgroundColor: 'var(--krona-color-bg-subtle)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 'var(--krona-space-3, 12px)',
            margin: 'var(--krona-space-4, 16px) 0',
          }}
        >
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              backgroundColor: 'var(--krona-color-danger-subtle)',
              color: 'var(--krona-color-danger)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>

          <h3
            style={{
              margin: 0,
              fontSize: 'var(--krona-font-size-lg, 18px)',
              fontWeight: 'var(--krona-font-weight-semibold, 600)',
              color: 'var(--krona-color-text-primary)',
            }}
          >
            {resolvedTitle}
          </h3>

          <p
            style={{
              margin: 0,
              maxWidth: '480px',
              fontSize: 'var(--krona-font-size-sm, 14px)',
              color: 'var(--krona-color-text-muted)',
            }}
          >
            {resolvedDesc}
          </p>

          <button
            type="button"
            className="krona-btn krona-btn--secondary krona-btn--sm"
            onClick={this.handleReset}
          >
            {t('feedback.errorBoundary.retry')}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
