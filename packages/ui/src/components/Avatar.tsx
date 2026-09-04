import React, { forwardRef, useState } from 'react';
import { useI18n } from '../i18n.js';

export type AvatarSize = 'sm' | 'md' | 'lg';

export interface AvatarProps extends React.HTMLAttributes<HTMLSpanElement> {
  src?: string;
  name?: string;
  initials?: string;
  size?: AvatarSize;
  alt?: string;
}

function computeInitials(name?: string, fallbackInitials?: string): string {
  if (fallbackInitials) return fallbackInitials.slice(0, 2).toUpperCase();
  if (!name) return '';

  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) {
    const single = parts[0] ?? '';
    return single.slice(0, 2).toUpperCase();
  }

  const first = parts[0] ?? '';
  const second = parts[1] ?? '';
  return ((first[0] ?? '') + (second[0] ?? '')).toUpperCase();
}

export const Avatar = forwardRef<HTMLSpanElement, AvatarProps>(function Avatar(
  { src, name, initials, size = 'md', alt, className = '', ...rest },
  ref,
) {
  const { t } = useI18n();
  const [hasImageError, setHasImageError] = useState(false);

  const displayInitials = computeInitials(name, initials);
  const accessibleLabel = name ?? alt ?? t('ui.avatar.default', 'Пользователь');

  const avatarClassNames = [
    'krona-avatar',
    `krona-avatar--${size}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const showImage = Boolean(src) && !hasImageError;

  return (
    <span
      ref={ref}
      role="img"
      aria-label={accessibleLabel}
      className={avatarClassNames}
      {...rest}
    >
      {showImage ? (
        <img
          src={src}
          alt={accessibleLabel}
          className="krona-avatar-img"
          onError={() => setHasImageError(true)}
        />
      ) : displayInitials ? (
        <span className="krona-avatar-fallback">{displayInitials}</span>
      ) : (
        <svg
          width="60%"
          height="60%"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </svg>
      )}
    </span>
  );
});
