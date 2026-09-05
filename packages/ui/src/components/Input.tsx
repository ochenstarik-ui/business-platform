import React, { forwardRef, useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: React.ReactNode;
  error?: React.ReactNode;
  helperText?: React.ReactNode;
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    error,
    helperText,
    disabled = false,
    required = false,
    id,
    className = '',
    wrapperClassName = '',
    'aria-describedby': userAriaDescribedBy,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const helperId = `${inputId}-helper`;
  const errorId = `${inputId}-error`;

  const describedByParts: string[] = [];
  if (userAriaDescribedBy) describedByParts.push(userAriaDescribedBy);
  if (error) describedByParts.push(errorId);
  if (helperText && !error) describedByParts.push(helperId);
  const describedBy = describedByParts.length > 0 ? describedByParts.join(' ') : undefined;

  const hasError = Boolean(error);

  const inputClassNames = [
    'krona-input',
    hasError ? 'krona-input--error' : '',
    disabled ? 'krona-input--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`krona-field-wrapper ${wrapperClassName}`.trim()}>
      {label && (
        <label
          htmlFor={inputId}
          className={`krona-label ${required ? 'krona-label--required' : ''}`.trim()}
        >
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        className={inputClassNames}
        disabled={disabled}
        required={required}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={describedBy}
        aria-required={required ? true : undefined}
        {...rest}
      />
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
