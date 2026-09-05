import React, { forwardRef, useId, useState } from 'react';

export interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onChange?: (checked: boolean) => void;
  disabled?: boolean;
  label?: React.ReactNode;
  id?: string;
  name?: string;
  className?: string;
}

export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch(
  {
    checked: controlledChecked,
    defaultChecked = false,
    onChange,
    disabled = false,
    label,
    id,
    name,
    className = '',
  },
  ref,
) {
  const generatedId = useId();
  const switchId = id || generatedId;

  const [uncontrolledChecked, setUncontrolledChecked] = useState(defaultChecked);
  const isControlled = controlledChecked !== undefined;
  const isChecked = isControlled ? controlledChecked : uncontrolledChecked;

  const handleToggle = () => {
    if (disabled) return;
    const nextValue = !isChecked;
    if (!isControlled) {
      setUncontrolledChecked(nextValue);
    }
    onChange?.(nextValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      handleToggle();
    }
  };

  const switchClassNames = [
    'krona-switch',
    isChecked ? 'krona-switch--checked' : '',
    disabled ? 'krona-switch--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label htmlFor={switchId} className={switchClassNames}>
      <button
        ref={ref}
        id={switchId}
        type="button"
        role="switch"
        name={name}
        aria-checked={isChecked}
        disabled={disabled}
        className="krona-switch-slider"
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
      >
        <span className="krona-switch-thumb" aria-hidden="true" />
      </button>
      {label && <span className="krona-switch-label">{label}</span>}
    </label>
  );
});
