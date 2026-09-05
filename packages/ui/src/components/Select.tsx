import React, { forwardRef, useId } from 'react';
import { useI18n } from '../i18n.js';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  options: SelectOption[];
  label?: React.ReactNode;
  error?: React.ReactNode;
  helperText?: React.ReactNode;
  placeholder?: string;
  wrapperClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  {
    options,
    label,
    error,
    helperText,
    placeholder,
    disabled = false,
    required = false,
    id,
    className = '',
    wrapperClassName = '',
    value,
    defaultValue,
    'aria-describedby': userAriaDescribedBy,
    ...rest
  },
  ref,
) {
  const { t } = useI18n();
  const generatedId = useId();
  const selectId = id || generatedId;
  const helperId = `${selectId}-helper`;
  const errorId = `${selectId}-error`;

  const describedByParts: string[] = [];
  if (userAriaDescribedBy) describedByParts.push(userAriaDescribedBy);
  if (error) describedByParts.push(errorId);
  if (helperText && !error) describedByParts.push(helperId);
  const describedBy = describedByParts.length > 0 ? describedByParts.join(' ') : undefined;

  const hasError = Boolean(error);
  const defaultPlaceholder = placeholder ?? t('ui.select.placeholder', 'Выберите значение...');

  const selectClassNames = [
    'krona-select',
    hasError ? 'krona-select--error' : '',
    disabled ? 'krona-select--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`krona-field-wrapper ${wrapperClassName}`.trim()}>
      {label && (
        <label
          htmlFor={selectId}
          className={`krona-label ${required ? 'krona-label--required' : ''}`.trim()}
        >
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        className={selectClassNames}
        disabled={disabled}
        required={required}
        value={value}
        defaultValue={defaultValue ?? (value === undefined && defaultPlaceholder ? '' : undefined)}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={describedBy}
        aria-required={required ? true : undefined}
        {...rest}
      >
        {defaultPlaceholder && (
          <option value="" disabled>
            {defaultPlaceholder}
          </option>
        )}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>
      {hasError ? (
        <div id={errorId} className="krona-error-text" role="alert">
          {error}
        </div>
      ) : helperText ? (
        <div id={helperId} className="krona-helper-text">
          {helperText}
        </div>
      ) : null}
    </div>
  );
});
