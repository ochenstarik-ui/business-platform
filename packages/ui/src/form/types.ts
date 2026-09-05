import type React from 'react';

export interface ValidationError {
  code: string;
  params?: Record<string, unknown> | undefined;
}

export type ValidatorFn<T = unknown> = (
  value: T,
  allValues: Record<string, unknown>,
) => ValidationError | null | undefined;

export interface FormState<T extends Record<string, unknown> = Record<string, unknown>> {
  values: T;
  errors: Record<string, ValidationError | string>;
  touched: Record<string, boolean>;
  isPristine: boolean;
  isDirty: boolean;
  isSubmitting: boolean;
  isSuccess: boolean;
  serverError: ValidationError | string | null;
}

export interface UseFormOptions<T extends Record<string, unknown> = Record<string, unknown>> {
  initialValues?: T | undefined;
  initialErrors?: Record<string, ValidationError | string> | undefined;
  rules?: Record<string, ValidatorFn[]> | undefined;
  onSubmit?: ((values: T) => Promise<void> | void) | undefined;
  onError?: ((errors: Record<string, ValidationError | string>) => void) | undefined;
}

export interface FieldRenderProps {
  id: string;
  name: string;
  value: unknown;
  onChange: (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> | unknown,
  ) => void;
  onBlur: () => void;
  error?: string | undefined;
  hasError: boolean;
  disabled?: boolean | undefined;
  required?: boolean | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  'aria-required'?: boolean | undefined;
  'aria-labelledby'?: string | undefined;
  ref: (element: HTMLElement | null) => void;
}

export interface FormInstance<
  T extends Record<string, unknown> = Record<string, unknown>,
> extends FormState<T> {
  getFieldValue: (name: string) => unknown;
  setFieldValue: (name: string, value: unknown) => void;
  setFieldTouched: (name: string, touched?: boolean) => void;
  setFieldError: (name: string, error: ValidationError | string | null) => void;
  setValues: (values: Partial<T>) => void;
  setServerErrors: (
    errors:
      | Record<string, ValidationError | string>
      | Array<{
          field?: string | undefined;
          code: string;
          params?: Record<string, unknown> | undefined;
        }>
      | string,
  ) => void;
  clearServerError: () => void;
  reset: (newValues?: Partial<T>) => void;
  validate: () => boolean;
  validateField: (name: string) => ValidationError | null;
  handleSubmit: (e?: React.FormEvent) => Promise<boolean>;
  registerField: (name: string, rules?: ValidatorFn[]) => () => void;
  registerFieldRef: (name: string, element: HTMLElement | null) => void;
  focusFirstError: () => boolean;
  getFieldProps: (name: string) => FieldRenderProps;
}
