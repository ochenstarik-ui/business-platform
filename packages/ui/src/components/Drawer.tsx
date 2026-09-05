import React, { useEffect, useId, useRef } from 'react';
import { t } from '@krona/config/i18n';
import { IconButton } from './IconButton.js';

export type DrawerSide = 'left' | 'right' | 'bottom';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  side?: DrawerSide;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  closeOnEscape?: boolean;
  closeOnBackdrop?: boolean;
  triggerRef?: React.RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  id?: string;
  className?: string;
}

export function Drawer({
  open,
  onClose,
  side = 'right',
  title,
  description,
  children,
  footer,
  closeOnEscape = true,
  closeOnBackdrop = true,
  triggerRef,
  restoreFocus = true,
  id,
  className = '',
}: DrawerProps): React.JSX.Element | null {
  const generatedId = useId();
  const drawerId = id || generatedId;
  const titleId = `${drawerId}-title`;
  const descId = `${drawerId}-desc`;

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  // Restore focus to trigger element when closing
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    if (open) {
      previousActiveElementRef.current =
        triggerRef?.current || (document.activeElement as HTMLElement | null);
      return undefined;
    }

    if (restoreFocus && previousActiveElementRef.current) {
      const elToFocus = previousActiveElementRef.current;
      previousActiveElementRef.current = null;
      const timer = setTimeout(() => {
        elToFocus?.focus?.();
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [open, restoreFocus, triggerRef]);

  // Handle unmount while open
  useEffect(() => {
    return () => {
      if (restoreFocus && previousActiveElementRef.current) {
        const elToFocus = previousActiveElementRef.current;
        previousActiveElementRef.current = null;
        setTimeout(() => {
          elToFocus?.focus?.();
        }, 0);
      }
    };
  }, [restoreFocus]);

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

    const drawerEl = drawerRef.current;
    if (!drawerEl) return;

    drawerEl.focus();

    const handleTabKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;

      const focusableEls = drawerEl.querySelectorAll<HTMLElement>(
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
      className="krona-drawer-backdrop"
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={drawerRef}
        id={drawerId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={`krona-drawer krona-drawer--${side} ${className}`.trim()}
      >
        {(title || description) && (
          <div className="krona-drawer-header">
            <div>
              {title && (
                <h2 id={titleId} className="krona-drawer-title">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descId} className="krona-drawer-description">
                  {description}
                </p>
              )}
            </div>
            <IconButton
              ariaLabel={t('ui.drawer.close')}
              ariaLabelKey="ui.drawer.close"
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
        {children && <div className="krona-drawer-body">{children}</div>}
        {footer && <div className="krona-drawer-footer">{footer}</div>}
      </div>
    </div>
  );
}
