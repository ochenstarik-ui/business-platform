import React, { cloneElement, isValidElement, useEffect, useId } from 'react';
import { formatError } from '../form/formatError.js';
import { useFormContext } from '../form/FormContext.js';
import type { FieldRenderProps, ValidationError, ValidatorFn } from '../form/types.js';
import { validators } from '../form/validators.js';

export interface FormFieldProps {
  name: string;
  label?: React.ReactNode | undefined;
  helperText?: React.ReactNode | undefined;
  error?: ValidationError | string | undefined;
  rules?: ValidatorFn[] | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  id?: string | undefined;
  className?: string | undefined;
  children: React.ReactNode | ((props: FieldRenderProps) => React.ReactNode);
}

export const FormField: React.FC<FormFieldProps> = ({
  name,
  label,
  helperText,
  error: explicitError,
  rules: userRules,
  required = false,
  disabled = false,
  id: explicitId,
  className = '',
  children,
}) => {
  const generatedId = useId();
  const form = useFormContext();

  const fieldId = explicitId || `krona-field-${name || generatedId}`;
  const labelId = `${fieldId}-label`;
  const errorId = `${fieldId}-error`;
  const helperId = `${fieldId}-helper`;

  // Combine user rules with required rule if required is true
  const combinedRules = React.useMemo(() => {
    const list = [...(userRules || [])];
    if (required && !list.length) {
      list.unshift(validators.required());
    }
    return list;
  }, [userRules, required]);

  // Register field with Form context
  useEffect(() => {
    if (form) {
      return form.registerField(name, combinedRules);
    }
    return undefined;
  }, [form, name, combinedRules]);

  // Determine error and touched state
  const formError = form?.errors[name];
  const isTouched = Boolean(form?.touched[name]);
  const isDirty = form ? form.values[name] !== undefined : false;

  const rawError =
    explicitError !== undefined ? explicitError : isTouched || isDirty ? formError : undefined;
  const hasError = Boolean(rawError);
  const formattedError = hasError ? formatError(rawError) : undefined;

  // Compute aria-describedby
  const describedByParts: string[] = [];
  if (hasError) {
    describedByParts.push(errorId);
  }
  if (helperText) {
    describedByParts.push(helperId);
  }
  const describedBy = describedByParts.length > 0 ? describedByParts.join(' ') : undefined;

  const value = form ? (form.values[name] ?? '') : '';

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> | unknown,
  ) => {
    if (form) {
      if (e && typeof e === 'object' && 'target' in e) {
        const target = (e as React.ChangeEvent<HTMLInputElement>).target;
        const val = target.type === 'checkbox' ? target.checked : target.value;
        form.setFieldValue(name, val);
      } else {
        form.setFieldValue(name, e);
      }
    }
  };

  const handleBlur = () => {
    if (form) {
      form.setFieldTouched(name, true);
    }
  };

  const handleRef = (el: HTMLElement | null) => {
    if (form) {
      form.registerFieldRef(name, el);
    }
  };

  const fieldProps: FieldRenderProps = {
    id: fieldId,
    name,
    value,
    onChange: handleChange,
    onBlur: handleBlur,
    error: formattedError,
    hasError,
    disabled: disabled || undefined,
    required: required || undefined,
    'aria-invalid': hasError ? true : undefined,
    'aria-describedby': describedBy,
    'aria-required': required ? true : undefined,
    'aria-labelledby': label ? labelId : undefined,
    ref: handleRef,
  };

  let renderedChild: React.ReactNode = null;

  if (typeof children === 'function') {
    renderedChild = children(fieldProps);
  } else if (isValidElement(children)) {
    const childProps = children.props as Record<string, unknown>;
    const existingDescribedBy =
      typeof childProps['aria-describedby'] === 'string'
        ? childProps['aria-describedby']
        : undefined;
    const mergedDescribedBy =
      [existingDescribedBy, describedBy].filter(Boolean).join(' ') || undefined;

    const childOverrides: Record<string, unknown> = {
      id: childProps['id'] || fieldId,
      name: childProps['name'] || name,
      disabled: disabled || Boolean(childProps['disabled']),
      required: required || Boolean(childProps['required']),
      'aria-invalid': hasError ? true : childProps['aria-invalid'],
      'aria-describedby': mergedDescribedBy,
      'aria-required': required ? true : undefined,
      'aria-labelledby': label ? labelId : childProps['aria-labelledby'],
    };

    if (label) {
      childOverrides['label'] = undefined;
    }
    if (hasError) {
      childOverrides['error'] = undefined;
    }
    if (helperText) {
      childOverrides['helperText'] = undefined;
    }

    if (form) {
      if (childProps['value'] === undefined) {
        childOverrides['value'] = value;
      }
      if (!childProps['onChange']) {
        childOverrides['onChange'] = handleChange;
      }
      if (!childProps['onBlur']) {
        childOverrides['onBlur'] = handleBlur;
      }
    }

    const existingRef = (children as unknown as { ref?: unknown }).ref;
    childOverrides['ref'] = (el: HTMLElement | null) => {
      handleRef(el);
      if (typeof existingRef === 'function') {
        (existingRef as (el: HTMLElement | null) => void)(el);
      } else if (existingRef && typeof existingRef === 'object' && 'current' in existingRef) {
        (existingRef as { current: HTMLElement | null }).current = el;
      }
    };

    renderedChild = cloneElement(children, childOverrides);
  } else {
    renderedChild = children;
  }

  const wrapperClasses = [
    'krona-form-field',
    hasError ? 'krona-form-field--error' : '',
    isDirty ? 'krona-form-field--dirty' : 'krona-form-field--pristine',
    disabled ? 'krona-form-field--disabled' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const labelClasses = [
    'krona-label',
    required ? 'krona-label--required' : '',
    disabled ? 'krona-label--disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapperClasses}>
      {label && (
        <label htmlFor={fieldId} id={labelId} className={labelClasses}>
          {label}
        </label>
      )}
      {renderedChild}
      {hasError && (
        <div id={errorId} className="krona-error-text" role="alert" aria-live="polite">
          {formattedError}
        </div>
      )}
      {helperText && (
        <div id={helperId} className="krona-helper-text">
          {helperText}
        </div>
      )}
    </div>
  );
};
