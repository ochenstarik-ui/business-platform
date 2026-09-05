import React, { forwardRef } from 'react';
import { useI18n } from '../i18n.js';
import { ButtonVariant, ButtonSize } from './Button.js';

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  ariaLabel: string;
  ariaLabelKey?: string;
  icon: React.ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    ariaLabel,
    ariaLabelKey,
    icon,
    variant = 'tertiary',
    size = 'md',
    loading = false,
    disabled = false,
    className = '',
    type = 'button',
    ...rest
  },
  ref,
) {
  const { t } = useI18n();
  const isDisabled = disabled || loading;
  const translatedLabel = t(ariaLabelKey ?? ariaLabel, ariaLabel);

  const classNames = [
    'krona-btn',
    'krona-icon-btn',
    `krona-icon-btn--${size}`,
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
      aria-label={translatedLabel}
      aria-busy={loading ? 'true' : undefined}
      title={translatedLabel}
      {...rest}
    >
      {loading ? (
        <span
          className="krona-loading-spinner krona-loading-spinner--sm"
          role="status"
          aria-label={t('ui.button.loading', 'Загрузка...')}
        />
      ) : (
        icon
      )}
    </button>
  );
});
