import React, { useEffect, useId, useRef, useState } from 'react';

export interface DropdownMenuItem {
  key: string;
  label?: React.ReactNode;
  icon?: React.ReactNode;
  disabled?: boolean;
  danger?: boolean;
  onClick?: () => void;
  divider?: boolean;
}

export interface DropdownProps {
  trigger: React.ReactNode;
  items: DropdownMenuItem[];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  id?: string;
}

export function Dropdown({
  trigger,
  items,
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  className = '',
  id,
}: DropdownProps): React.JSX.Element {
  const generatedId = useId();
  const dropdownId = id || generatedId;
  const menuId = `${dropdownId}-menu`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLUListElement | null>(null);

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = (nextOpen: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(nextOpen);
    }
    onOpenChange?.(nextOpen);
  };

  const handleToggle = () => {
    setOpen(!isOpen);
  };

  // Click outside and Escape handlers
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Arrow key navigation
  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (!menuRef.current) return;

    const actionItems = Array.from(
      menuRef.current.querySelectorAll<HTMLButtonElement>(
        'button[role="menuitem"]:not([disabled])',
      ),
    );
    if (actionItems.length === 0) return;

    const currentIndex = actionItems.findIndex((el) => el === document.activeElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = currentIndex < actionItems.length - 1 ? currentIndex + 1 : 0;
      actionItems[nextIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : actionItems.length - 1;
      actionItems[prevIndex]?.focus();
    }
  };

  return (
    <div ref={containerRef} className="krona-dropdown-anchor">
      <div
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleToggle();
          }
        }}
        style={{ display: 'inline-flex' }}
      >
        {trigger}
      </div>

      {isOpen && (
        <ul
          ref={menuRef}
          id={menuId}
          role="menu"
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
          className={`krona-dropdown-menu ${className}`.trim()}
        >
          {items.map((item) => {
            if (item.divider) {
              return (
                <li
                  key={item.key}
                  role="separator"
                  className="krona-dropdown-divider"
                  aria-hidden="true"
                />
              );
            }

            return (
              <li key={item.key} role="none">
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  aria-disabled={item.disabled ? true : undefined}
                  tabIndex={-1}
                  className={`krona-dropdown-item ${
                    item.danger ? 'krona-dropdown-item--danger' : ''
                  }`.trim()}
                  onClick={() => {
                    item.onClick?.();
                    setOpen(false);
                  }}
                >
                  {item.icon && <span aria-hidden="true">{item.icon}</span>}
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
