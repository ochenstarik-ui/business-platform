import React, { useEffect, useId, useRef } from 'react';
import { useI18n } from '../i18n.js';
import { IconButton } from './IconButton.js';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  closeOnEscape?: boolean;
  closeOnBackdrop?: boolean;
  id?: string;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  closeOnEscape = true,
  closeOnBackdrop = true,
  id,
  className = '',
}: ModalProps): React.JSX.Element | null {
  const { t } = useI18n();
  const generatedId = useId();
  const modalId = id || generatedId;
  const titleId = `${modalId}-title`;
  const descId = `${modalId}-desc`;

  const modalRef = useRef<HTMLDivElement | null>(null);

  // Escape key handler
  useEffect(() => {
    if (!open || !closeOnEscape) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, closeOnEscape, onClose]);

  // Focus trap baseline
  useEffect(() => {
    if (!open) return;

    const modalEl = modalRef.current;
    if (!modalEl) return;

    // Focus modal container on mount
    modalEl.focus();

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      const focusableEls = modalEl.querySelectorAll<HTMLElement>(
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
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        id={modalId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`krona-modal ${className}`.trim()}
      >
        {(title || description) && (
          <div className="krona-modal-header">
            <div>
              {title && (
                <h2 id={titleId} className="krona-modal-title">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="krona-modal-description">
                  {description}
                </p>
              )}
            </div>
            <IconButton
              ariaLabel={t('ui.modal.close', 'Закрыть окно')}
              ariaLabelKey="ui.modal.close"
              size="sm"
              variant="tertiary"
              onClick={onClose}
              icon={
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              }
            />
          </div>
        )}
        {children && <div className="krona-modal-body">{children}</div>}
        {footer && <div className="krona-modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
