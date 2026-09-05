/**
 * @krona/ui - QuickActionTile Component (W-45)
 * Large button tile with icon, title, optional shortcut hint, and accessible keyboard states.
 */

import React from 'react';
import type { QuickActionTileProps } from './types.js';

export function QuickActionTile({
  action,
  className = '',
}: QuickActionTileProps): React.JSX.Element {
  const { label, icon, subtitle, shortcut, disabled = false, onClick } = action;

  return (
    <button
      type="button"
      className={`krona-quick-action-tile ${disabled ? 'krona-quick-action-tile--disabled' : ''} ${className}`.trim()}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      <div className="krona-quick-action-icon" aria-hidden="true">
        {icon}
      </div>
      <div className="krona-quick-action-content">
        <span className="krona-quick-action-label">{label}</span>
        {subtitle && <span className="krona-quick-action-subtitle">{subtitle}</span>}
      </div>
      {shortcut && (
        <kbd className="krona-quick-action-shortcut" aria-hidden="true">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}
