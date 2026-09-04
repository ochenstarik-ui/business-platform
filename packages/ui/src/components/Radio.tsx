import React, {
  createContext,
  forwardRef,
  useContext,
  useId,
  useRef,
  useState,
} from 'react';

interface RadioContextValue {
  name: string;
  selectedValue: string | undefined;
  disabled: boolean;
  onChange: (value: string) => void;
  registerValue: (value: string, disabled: boolean) => void;
  unregisterValue: (value: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>, currentValue: string) => void;
}

const RadioContext = createContext<RadioContextValue | null>(null);

export interface RadioGroupProps {
  name: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  label?: React.ReactNode;
  error?: React.ReactNode;
  helperText?: React.ReactNode;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
  id?: string;
}

export const RadioGroup = forwardRef<HTMLDivElement, RadioGroupProps>(function RadioGroup(
  {
    name,
    value: controlledValue,
    defaultValue,
    onChange,
    label,
    error,
    helperText,
    disabled = false,
    children,
    className = '',
    id,
  },
  ref,
) {
  const generatedId = useId();
  const groupId = id || generatedId;
  const errorId = `${groupId}-error`;
  const helperId = `${groupId}-helper`;

  const [uncontrolledValue, setUncontrolledValue] = useState<string | undefined>(defaultValue);
  const isControlled = controlledValue !== undefined;
  const currentValue = isControlled ? controlledValue : uncontrolledValue;

  const itemsRef = useRef<Map<string, boolean>>(new Map());

  const registerValue = (val: string, itemDisabled: boolean) => {
    itemsRef.current.set(val, itemDisabled);
  };

  const unregisterValue = (val: string) => {
    itemsRef.current.delete(val);
  };

  const handleChange = (val: string) => {
    if (!isControlled) {
      setUncontrolledValue(val);
    }
    onChange?.(val);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>, val: string) => {
    const isNext = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    const isPrev = e.key === 'ArrowUp' || e.key === 'ArrowLeft';

    if (!isNext && !isPrev) return;

    e.preventDefault();
    const availableItems = Array.from(itemsRef.current.entries()).filter(
      ([, itemDisabled]) => !itemDisabled && !disabled,
    );

    if (availableItems.length === 0) return;

    const currentIndex = availableItems.findIndex(([itemVal]) => itemVal === val);
    let nextIndex = currentIndex;

    if (isNext) {
      nextIndex = currentIndex < availableItems.length - 1 ? currentIndex + 1 : 0;
    } else if (isPrev) {
      nextIndex = currentIndex > 0 ? currentIndex - 1 : availableItems.length - 1;
    }

    const nextItem = availableItems[nextIndex];
    if (nextItem) {
      const [nextVal] = nextItem;
      handleChange(nextVal);
      // Focus corresponding input
      const nextInput = document.querySelector<HTMLInputElement>(
        `input[name="${name}"][value="${nextVal}"]`,
      );
      nextInput?.focus();
    }
  };

  const hasError = Boolean(error);

  return (
    <div
      ref={ref}
      id={groupId}
      role="radiogroup"
      aria-labelledby={label ? `${groupId}-label` : undefined}
      aria-describedby={hasError ? errorId : helperText ? helperId : undefined}
      className={`krona-field-wrapper ${className}`.trim()}
    >
      {label && (
        <span id={`${groupId}-label`} className="krona-label">
          {label}
        </span>
      )}
      <div className="krona-radio-group">
        <RadioContext.Provider
          value={{
            name,
            selectedValue: currentValue,
            disabled,
            onChange: handleChange,
            registerValue,
            unregisterValue,
            onKeyDown: handleKeyDown,
          }}
        >
          {children}
        </RadioContext.Provider>
      </div>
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

export interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  value: string;
  label?: React.ReactNode;
}

export const Radio = forwardRef<HTMLInputElement, RadioProps>(function Radio(
  { value, label, disabled = false, id, className = '', ...rest },
  ref,
) {
  const context = useContext(RadioContext);
  const generatedId = useId();
  const inputId = id || generatedId;

  const isChecked = context ? context.selectedValue === value : rest.checked;
  const isDisabled = disabled || (context ? context.disabled : false);

  React.useEffect(() => {
    if (context) {
      context.registerValue(value, Boolean(isDisabled));
      return () => {
        context.unregisterValue(value);
      };
    }
    return undefined;
  }, [context, value, isDisabled]);

  const handleChange = () => {
    if (context) {
      context.onChange(value);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (context) {
      context.onKeyDown(e, value);
    }
    rest.onKeyDown?.(e);
  };

  const radioClassNames = [
    'krona-radio',
    isChecked ? 'krona-radio--checked' : '',
    isDisabled ? 'krona-radio--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <label htmlFor={inputId} className={radioClassNames}>
      <input
        ref={ref}
        id={inputId}
        type="radio"
        name={context ? context.name : rest.name}
        value={value}
        checked={isChecked}
        disabled={isDisabled}
        className="krona-radio-input"
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        {...rest}
      />
      <span
        className={`krona-radio-indicator ${
          isDisabled ? 'krona-radio-indicator--disabled' : ''
        }`.trim()}
        aria-hidden="true"
      >
        <span className="krona-radio-dot" />
      </span>
      {label && <span className="krona-radio-label">{label}</span>}
    </label>
  );
});
