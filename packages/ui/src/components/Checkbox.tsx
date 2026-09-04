import React, { forwardRef, useEffect, useId, useRef } from 'react';

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode;
  indeterminate?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  {
    checked,
    indeterminate = false,
    disabled = false,
    label,
    id,
    className = '',
    onChange,
    ...rest
  },
  ref,
) {
  const generatedId = useId();
  const inputId = id || generatedId;
  const internalRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (internalRef.current) {
      internalRef.current.indeterminate = Boolean(indeterminate);
    }
  }, [indeterminate]);

  const isChecked = Boolean(checked) && !indeterminate;

  const wrapperClassNames = [
    'krona-checkbox',
    isChecked ? 'krona-checkbox--checked' : '',
    indeterminate ? 'krona-checkbox--indeterminate' : '',
    disabled ? 'krona-checkbox--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label htmlFor={inputId} className={wrapperClassNames}>
      <input
        ref={(node) => {
          internalRef.current = node;
          if (typeof ref === 'function') {
            ref(node);
          } else if (ref) {
            ref.current = node;
          }
        }}
        id={inputId}
        type="checkbox"
        className="krona-checkbox-input"
        checked={checked}
        disabled={disabled}
        aria-checked={indeterminate ? 'mixed' : Boolean(checked)}
        onChange={onChange}
        readOnly={rest.readOnly ?? (checked !== undefined && !onChange ? true : undefined)}
        {...rest}
      />
      <span
        className={`krona-checkbox-indicator ${
          disabled ? 'krona-checkbox-indicator--disabled' : ''
        }`.trim()}
        aria-hidden="true"
      >
        {indeterminate ? (
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <line x1="2.5" y1="6" x2="9.5" y2="6" />
          </svg>
        ) : isChecked ? (
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="2.5 6 5 8.5 9.5 3.5" />
          </svg>
        ) : null}
      </span>
      {label && <span className="krona-checkbox-label">{label}</span>}
    </label>
  );
});
