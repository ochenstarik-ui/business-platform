import React, { forwardRef } from 'react';
import { t } from '@krona/config/i18n';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    disabled = false,
    className = '',
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;

  const classNames = [
    'krona-btn',
    `krona-btn--${variant}`,
    `krona-btn--${size}`,
    loading ? 'krona-btn--loading' : '',
    isDisabled ? 'krona-btn--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={ref}
      type={type}
      className={classNames}
      disabled={isDisabled}
      aria-busy={loading ? 'true' : undefined}
      {...rest}
    >
      {loading && (
        <span
          className="krona-loading-spinner krona-loading-spinner--sm"
          role="status"
          aria-label={t('ui.button.loading')}
        />
      )}
      {children}
    </button>
  );
});
