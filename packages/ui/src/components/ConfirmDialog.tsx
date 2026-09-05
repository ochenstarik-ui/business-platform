import React, { useEffect, useId, useRef } from 'react';
import { t } from '@krona/config/i18n';
import type { ConfirmDialogProps } from '../feedback/types.js';
import { Button } from './Button.js';

export function ConfirmDialog({
  open,
  onConfirm,
  onCancel,
  title,
  titleKey,
  message,
  messageKey,
  confirmLabel,
  confirmLabelKey,
  cancelLabel,
  cancelLabelKey,
  destructive = false,
  loading = false,
  triggerRef,
  id,
  className = '',
}: ConfirmDialogProps): React.JSX.Element | null {
  const generatedId = useId();
  const dialogId = id || generatedId;
  const titleId = `${dialogId}-title`;
  const descId = `${dialogId}-desc`;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  const resolvedTitle = title || (titleKey ? t(titleKey) : t('feedback.confirm.defaultTitle'));
  const resolvedMessage = message || (messageKey ? t(messageKey) : t('feedback.confirm.defaultMessage'));

  const resolvedCancelLabel =
    cancelLabel || (cancelLabelKey ? t(cancelLabelKey) : t('feedback.confirm.cancelButton'));

  const resolvedConfirmLabel =
    confirmLabel ||
    (confirmLabelKey
      ? t(confirmLabelKey)
      : destructive
        ? t('feedback.confirm.destructiveConfirmButton')
        : t('feedback.confirm.confirmButton'));

  // Remember previously focused element and restore on close
  useEffect(() => {
    if (typeof document === 'undefined') return;

    if (open) {
      previousActiveElementRef.current =
        triggerRef?.current || (document.activeElement as HTMLElement | null);

      // Safe option (Cancel button) receives focus by default!
      const timer = setTimeout(() => {
        cancelButtonRef.current?.focus();
      }, 0);

      return () => {
        clearTimeout(timer);
      };
    }

    if (previousActiveElementRef.current) {
      const elToFocus = previousActiveElementRef.current;
      previousActiveElementRef.current = null;
      const timer = setTimeout(() => {
        elToFocus?.focus?.();
      }, 0);
      return () => {
        clearTimeout(timer);
      };
    }

    return undefined;
  }, [open, triggerRef]);

  // Escape key handler
  useEffect(() => {
    if (typeof window === 'undefined' || !open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  // Focus trap
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined' || !open) return;

    const dialogEl = dialogRef.current;
    if (!dialogEl) return;

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      const focusableEls = dialogEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusableEls.length === 0) {
        e.preventDefault();
        return;
      }

      const firstEl = focusableEls[0];
      const lastEl = focusableEls[focusableEls.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === firstEl && lastEl) {
          e.preventDefault();
          lastEl.focus();
        }
      } else {
        if (document.activeElement === lastEl && firstEl) {
          e.preventDefault();
          firstEl.focus();
        }
      }
    };

    window.addEventListener('keydown', handleTabKey);
    return () => window.removeEventListener('keydown', handleTabKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="krona-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) {
          onCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        id={dialogId}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className={`krona-modal krona-confirm-dialog ${className}`.trim()}
        style={{ maxWidth: '460px' }}
      >
        <div className="krona-modal-header">
          <h2 id={titleId} className="krona-modal-title">
            {resolvedTitle}
          </h2>
        </div>

        <div className="krona-modal-body">
          <p id={descId} className="krona-modal-description" style={{ margin: 0 }}>
            {resolvedMessage}
          </p>
        </div>

        <div
          className="krona-modal-footer"
          style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--krona-space-3, 12px)' }}
        >
          {/* Cancel button is safe and focused by default */}
          <button
            ref={cancelButtonRef}
            type="button"
            className="krona-btn krona-btn--secondary krona-btn--md"
            disabled={loading}
            onClick={onCancel}
          >
            {resolvedCancelLabel}
          </button>

          {/* Confirm button (danger if destructive, primary otherwise) */}
          <Button
            variant={destructive ? 'danger' : 'primary'}
            size="md"
            loading={loading}
            onClick={onConfirm}
          >
            {resolvedConfirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
