import React, { forwardRef, useId, useRef, useEffect } from 'react';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: React.ReactNode;
  error?: React.ReactNode;
  helperText?: React.ReactNode;
  autoGrow?: boolean;
  wrapperClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  {
    label,
    error,
    helperText,
    autoGrow = false,
    rows = 3,
    maxLength,
    disabled = false,
    required = false,
    id,
    className = '',
    wrapperClassName = '',
    onInput,
    'aria-describedby': userAriaDescribedBy,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const textareaId = id || generatedId;
  const helperId = `${textareaId}-helper`;
  const errorId = `${textareaId}-error`;
  const internalRef = useRef<HTMLTextAreaElement | null>(null);

  const describedByParts: string[] = [];
  if (userAriaDescribedBy) describedByParts.push(userAriaDescribedBy);
  if (error) describedByParts.push(errorId);
  if (helperText && !error) describedByParts.push(helperId);
  const describedBy = describedByParts.length > 0 ? describedByParts.join(' ') : undefined;

  const hasError = Boolean(error);

  const handleInput: React.FormEventHandler<HTMLTextAreaElement> = (e) => {
    if (autoGrow) {
      const target = e.currentTarget;
      target.style.height = 'auto';
      target.style.height = `${target.scrollHeight}px`;
    }
    (onInput as React.FormEventHandler<HTMLTextAreaElement> | undefined)?.(e);
  };

  useEffect(() => {
    if (autoGrow && internalRef.current) {
      internalRef.current.style.height = 'auto';
      internalRef.current.style.height = `${internalRef.current.scrollHeight}px`;
    }
  }, [autoGrow]);

  const textareaClassNames = [
    'krona-textarea',
    hasError ? 'krona-textarea--error' : '',
    disabled ? 'krona-textarea--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`krona-field-wrapper ${wrapperClassName}`.trim()}>
      {label && (
        <label
          htmlFor={textareaId}
          className={`krona-label ${required ? 'krona-label--required' : ''}`.trim()}
        >
          {label}
        </label>
      )}
      <textarea
        ref={(node) => {
          internalRef.current = node;
          if (typeof ref === 'function') {
            ref(node);
          } else if (ref) {
            ref.current = node;
          }
        }}
        id={textareaId}
        rows={rows}
        maxLength={maxLength}
        className={textareaClassNames}
        disabled={disabled}
        required={required}
        aria-invalid={hasError ? true : undefined}
        aria-describedby={describedBy}
        aria-required={required ? true : undefined}
        onInput={handleInput}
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
