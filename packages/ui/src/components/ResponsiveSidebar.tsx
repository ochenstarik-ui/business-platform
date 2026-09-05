import React, { useCallback, useId, useRef, useState } from 'react';
import { t } from '@krona/config/i18n';
import { Drawer } from './Drawer.js';
import { useIsMobile } from '../hooks/useIsMobile.js';

export interface ResponsiveNavItem {
  id: string;
  label: string;
  labelKey?: string | undefined;
  icon?: React.ReactNode | undefined;
  path?: string | undefined;
  href?: string | undefined;
  badge?: React.ReactNode | undefined;
  disabled?: boolean | undefined;
  onClick?: (() => void) | undefined;
}

export interface ResponsiveSidebarProps {
  items?: readonly ResponsiveNavItem[] | undefined;
  activeId?: string | undefined;
  onSelect?: ((id: string, item: ResponsiveNavItem) => void) | undefined;
  header?: React.ReactNode | undefined;
  footer?: React.ReactNode | undefined;
  children?: React.ReactNode | undefined;
  isMobile?: boolean | undefined;
  open?: boolean | undefined;
  onOpenChange?: ((open: boolean) => void) | undefined;
  trigger?: React.ReactNode | undefined;
  toggleAriaLabel?: string | undefined;
  toggleAriaLabelKey?: string | undefined;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
  className?: string | undefined;
}

export function ResponsiveSidebar({
  items = [],
  activeId,
  onSelect,
  header,
  footer,
  children,
  isMobile: explicitIsMobile,
  open: controlledOpen,
  onOpenChange,
  trigger,
  toggleAriaLabel,
  toggleAriaLabelKey,
  title,
  titleKey,
  className = '',
}: ResponsiveSidebarProps): React.JSX.Element {
  const instanceId = useId();
  const drawerId = `krona-sidebar-drawer-${instanceId}`;
  const toggleButtonRef = useRef<HTMLButtonElement | null>(null);

  const autoIsMobile = useIsMobile();
  const isMobile = explicitIsMobile !== undefined ? explicitIsMobile : autoIsMobile;

  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (controlledOpen === undefined) {
        setInternalOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [controlledOpen, onOpenChange],
  );

  const handleItemClick = useCallback(
    (item: ResponsiveNavItem) => {
      if (item.disabled) return;
      item.onClick?.();
      onSelect?.(item.id, item);
      // Close mobile drawer when an item is selected
      handleOpenChange(false);
    },
    [onSelect, handleOpenChange],
  );

  const resolvedToggleLabel =
    toggleAriaLabel ||
    (toggleAriaLabelKey ? t(toggleAriaLabelKey) : t('ui.navigation.toggleMenu'));

  const resolvedTitle =
    title || (titleKey ? t(titleKey) : t('ui.navigation.menu'));

  const resolvedAriaTitle =
    typeof title === 'string'
      ? title
      : titleKey
        ? t(titleKey)
        : t('ui.navigation.menu');

  const renderNavList = () => {
    if (items.length === 0) return null;

    return (
      <nav className="krona-sidebar-nav" aria-label={resolvedAriaTitle}>
        <ul className="krona-sidebar-nav-list">
          {items.map((item) => {
            const isActive = item.id === activeId;
            const itemLabel = item.labelKey ? t(item.labelKey) : item.label;

            return (
              <li key={item.id} className="krona-sidebar-nav-item">
                <a
                  href={item.href || item.path || '#'}
                  data-testid={`sidebar-item-${item.id}`}
                  className={[
                    'krona-sidebar-nav-link',
                    'krona-touch-target',
                    isActive ? 'krona-sidebar-nav-link--active' : '',
                    item.disabled ? 'krona-sidebar-nav-link--disabled' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  aria-current={isActive ? 'page' : undefined}
                  aria-disabled={item.disabled ? 'true' : undefined}
                  tabIndex={item.disabled ? -1 : 0}
                  onClick={(e) => {
                    e.preventDefault();
                    if (!item.disabled) {
                      handleItemClick(item);
                    }
                  }}
                >
                  {item.icon && (
                    <span className="krona-sidebar-nav-icon" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="krona-sidebar-nav-label">{itemLabel}</span>
                  {item.badge && <span className="krona-sidebar-nav-badge">{item.badge}</span>}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  };

  const renderContent = () => (
    <div className="krona-sidebar-inner">
      {header && <div className="krona-sidebar-header">{header}</div>}
      {renderNavList()}
      {children && <div className="krona-sidebar-custom-content">{children}</div>}
      {footer && <div className="krona-sidebar-footer">{footer}</div>}
    </div>
  );

  // Desktop mode explicit
  if (isMobile === false && explicitIsMobile !== undefined) {
    return (
      <aside className={`krona-responsive-sidebar krona-responsive-sidebar--desktop ${className}`.trim()}>
        {renderContent()}
      </aside>
    );
  }

  // Mobile mode explicit
  if (isMobile === true && explicitIsMobile !== undefined) {
    return (
      <div className={`krona-responsive-sidebar krona-responsive-sidebar--mobile ${className}`.trim()}>
        {trigger ? (
          <span
            ref={toggleButtonRef as unknown as React.RefObject<HTMLSpanElement>}
            onClick={() => handleOpenChange(!isOpen)}
          >
            {trigger}
          </span>
        ) : (
          <button
            ref={toggleButtonRef}
            type="button"
            className="krona-sidebar-toggle krona-touch-target"
            aria-label={resolvedToggleLabel}
            aria-expanded={isOpen}
            aria-controls={drawerId}
            onClick={() => handleOpenChange(!isOpen)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        )}

        <Drawer
          id={drawerId}
          open={isOpen}
          onClose={() => handleOpenChange(false)}
          side="left"
          triggerRef={toggleButtonRef}
          title={resolvedTitle}
          className="krona-sidebar-drawer"
        >
          {renderContent()}
        </Drawer>
      </div>
    );
  }

  // Responsive mode (adapts via CSS and useIsMobile)
  return (
    <div
      className={`krona-responsive-sidebar-wrapper ${
        isMobile ? 'krona-responsive-sidebar-wrapper--mobile' : 'krona-responsive-sidebar-wrapper--desktop'
      }`.trim()}
    >
      <aside className={`krona-responsive-sidebar krona-responsive-sidebar--desktop ${className}`.trim()}>
        {renderContent()}
      </aside>

      <div className={`krona-responsive-sidebar krona-responsive-sidebar--mobile ${className}`.trim()}>
        {trigger ? (
          <span
            ref={toggleButtonRef as unknown as React.RefObject<HTMLSpanElement>}
            onClick={() => handleOpenChange(!isOpen)}
          >
            {trigger}
          </span>
        ) : (
          <button
            ref={toggleButtonRef}
            type="button"
            className="krona-sidebar-toggle krona-touch-target"
            aria-label={resolvedToggleLabel}
            aria-expanded={isOpen}
            aria-controls={drawerId}
            onClick={() => handleOpenChange(!isOpen)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        )}

        <Drawer
          id={drawerId}
          open={isOpen}
          onClose={() => handleOpenChange(false)}
          side="left"
          triggerRef={toggleButtonRef}
          title={resolvedTitle}
          className="krona-sidebar-drawer"
        >
          {renderContent()}
        </Drawer>
      </div>
    </div>
  );
}
