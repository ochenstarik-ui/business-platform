import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { formatError } from './formatError.js';
import type {
  FieldRenderProps,
  FormInstance,
  UseFormOptions,
  ValidationError,
  ValidatorFn,
} from './types.js';

function isValuesEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export class FormStore<
  T extends Record<string, unknown> = Record<string, unknown>,
> implements FormInstance<T> {
  values: T;
  errors: Record<string, ValidationError | string>;
  touched: Record<string, boolean>;
  isPristine: boolean;
  isDirty: boolean;
  isSubmitting: boolean;
  isSuccess: boolean;
  serverError: ValidationError | string | null;

  private initialValues: T;
  private options: UseFormOptions<T>;
  private fieldRules = new Map<string, ValidatorFn[]>();
  private fieldRefs = new Map<string, HTMLElement>();
  private fieldOrder: string[] = [];
  private listeners = new Set<() => void>();

  constructor(options: UseFormOptions<T> = {}) {
    this.options = options;
    this.initialValues = (options.initialValues ? { ...options.initialValues } : {}) as T;
    this.values = (options.initialValues ? { ...options.initialValues } : {}) as T;
    this.errors = options.initialErrors ? { ...options.initialErrors } : {};
    this.touched = {};
    this.isPristine = true;
    this.isDirty = false;
    this.isSubmitting = false;
    this.isSuccess = false;
    this.serverError = null;

    if (options.rules) {
      for (const [key, rules] of Object.entries(options.rules)) {
        if (rules) {
          this.fieldRules.set(key, rules);
          if (!this.fieldOrder.includes(key)) {
            this.fieldOrder.push(key);
          }
        }
      }
    }
  }

  updateOptions(options: UseFormOptions<T>): void {
    this.options = options;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private updateDirtyState(): void {
    this.isDirty = !isValuesEqual(this.values, this.initialValues);
    this.isPristine = !this.isDirty;
  }

  registerField = (name: string, rules?: ValidatorFn[]): (() => void) => {
    if (rules && rules.length > 0) {
      this.fieldRules.set(name, rules);
    }
    if (!this.fieldOrder.includes(name)) {
      this.fieldOrder.push(name);
    }

    return () => {
      this.fieldRules.delete(name);
      this.fieldRefs.delete(name);
      const idx = this.fieldOrder.indexOf(name);
      if (idx !== -1) {
        this.fieldOrder.splice(idx, 1);
      }
    };
  };

  registerFieldRef = (name: string, element: HTMLElement | null): void => {
    if (element) {
      this.fieldRefs.set(name, element);
    } else {
      this.fieldRefs.delete(name);
    }
  };

  validateField = (name: string): ValidationError | null => {
    const rules = this.fieldRules.get(name);
    if (!rules || rules.length === 0) {
      return null;
    }

    const value = this.values[name];
    for (const rule of rules) {
      const error = rule(value, this.values);
      if (error) {
        return error;
      }
    }

    return null;
  };

  validate = (): boolean => {
    const nextErrors: Record<string, ValidationError | string> = {};
    let hasErrors = false;

    for (const name of this.fieldOrder) {
      const error = this.validateField(name);
      if (error) {
        nextErrors[name] = error;
        hasErrors = true;
      }
    }

    this.errors = nextErrors;
    this.notify();
    return !hasErrors;
  };

  focusFirstError = (): boolean => {
    for (const name of this.fieldOrder) {
      if (this.errors[name]) {
        const el = this.fieldRefs.get(name);
        if (el && typeof el.focus === 'function') {
          el.focus();
          return true;
        }
      }
    }
    return false;
  };

  getFieldValue = (name: string): unknown => {
    return this.values[name];
  };

  setFieldValue = (name: string, value: unknown): void => {
    this.values = { ...this.values, [name]: value };
    this.updateDirtyState();

    if (this.errors[name]) {
      const nextErrors = { ...this.errors };
      delete nextErrors[name];
      this.errors = nextErrors;
    }

    this.isSuccess = false;
    this.notify();
  };

  setFieldTouched = (name: string, isTouched = true): void => {
    this.touched = { ...this.touched, [name]: isTouched };

    if (isTouched) {
      const error = this.validateField(name);
      if (error) {
        this.errors = { ...this.errors, [name]: error };
      } else if (this.errors[name]) {
        const nextErrors = { ...this.errors };
        delete nextErrors[name];
        this.errors = nextErrors;
      }
    }

    this.notify();
  };

  setFieldError = (name: string, error: ValidationError | string | null): void => {
    if (!error) {
      const next = { ...this.errors };
      delete next[name];
      this.errors = next;
    } else {
      this.errors = { ...this.errors, [name]: error };
    }
    this.notify();
  };

  setValues = (newValues: Partial<T>): void => {
    this.values = { ...this.values, ...newValues };
    this.updateDirtyState();
    this.notify();
  };

  setServerErrors = (
    serverErrors:
      | Record<string, ValidationError | string>
      | Array<{
          field?: string | undefined;
          code: string;
          params?: Record<string, unknown> | undefined;
        }>
      | string,
  ): void => {
    if (typeof serverErrors === 'string') {
      this.serverError = serverErrors;
      this.notify();
      return;
    }

    if (Array.isArray(serverErrors)) {
      const fieldErrors: Record<string, ValidationError | string> = {};
      let rootError: ValidationError | string | null = null;

      for (const item of serverErrors) {
        if (item.field) {
          fieldErrors[item.field] = { code: item.code, params: item.params };
        } else {
          rootError = { code: item.code, params: item.params };
        }
      }

      if (Object.keys(fieldErrors).length > 0) {
        this.errors = { ...this.errors, ...fieldErrors };
        const nextTouched = { ...this.touched };
        for (const key of Object.keys(fieldErrors)) {
          nextTouched[key] = true;
        }
        this.touched = nextTouched;
      }
      if (rootError) {
        this.serverError = rootError;
      }
      this.notify();
      return;
    }

    if (typeof serverErrors === 'object' && serverErrors !== null) {
      const fieldErrors: Record<string, ValidationError | string> = {};
      let rootError: ValidationError | string | null = null;

      for (const [key, err] of Object.entries(serverErrors)) {
        if (key === 'root' || key === '_root') {
          rootError = err;
        } else {
          fieldErrors[key] = err;
        }
      }

      if (Object.keys(fieldErrors).length > 0) {
        this.errors = { ...this.errors, ...fieldErrors };
        const nextTouched = { ...this.touched };
        for (const key of Object.keys(fieldErrors)) {
          nextTouched[key] = true;
        }
        this.touched = nextTouched;
      }
      if (rootError) {
        this.serverError = rootError;
      }
      this.notify();
    }
  };

  clearServerError = (): void => {
    this.serverError = null;
    this.notify();
  };

  reset = (newValues?: Partial<T>): void => {
    const nextVals = (
      newValues ? { ...this.initialValues, ...newValues } : this.initialValues
    ) as T;
    this.values = nextVals;
    this.errors = this.options.initialErrors ? { ...this.options.initialErrors } : {};
    this.touched = {};
    this.isSubmitting = false;
    this.isSuccess = false;
    this.serverError = null;
    this.updateDirtyState();
    this.notify();
  };

  handleSubmit = async (e?: React.FormEvent): Promise<boolean> => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    // Synchronous double-submit guard
    if (this.isSubmitting) {
      return false;
    }

    this.serverError = null;
    this.isSuccess = false;

    // Validate all fields
    const nextErrors: Record<string, ValidationError | string> = {};
    const nextTouched: Record<string, boolean> = {};
    let hasErrors = false;

    for (const name of this.fieldOrder) {
      nextTouched[name] = true;
      const err = this.validateField(name);
      if (err) {
        nextErrors[name] = err;
        hasErrors = true;
      }
    }

    this.touched = { ...this.touched, ...nextTouched };
    this.errors = nextErrors;

    if (hasErrors) {
      this.focusFirstError();
      this.options.onError?.(nextErrors);
      this.notify();
      return false;
    }

    // Mark as submitting
    this.isSubmitting = true;
    this.notify();

    try {
      if (this.options.onSubmit) {
        await this.options.onSubmit(this.values);
      }
      this.isSuccess = true;
      this.isSubmitting = false;
      this.notify();
      return true;
    } catch (err: unknown) {
      this.isSubmitting = false;
      this.isSuccess = false;

      if (err && typeof err === 'object') {
        const errObj = err as Record<string, unknown>;
        if (errObj['errors']) {
          this.setServerErrors(errObj['errors'] as Record<string, ValidationError | string>);
        } else if (errObj['field'] && errObj['code']) {
          this.setServerErrors([
            {
              field: String(errObj['field']),
              code: String(errObj['code']),
              params: errObj['params'] as Record<string, unknown> | undefined,
            },
          ]);
        } else if (errObj['code']) {
          this.serverError = {
            code: String(errObj['code']),
            params: errObj['params'] as Record<string, unknown> | undefined,
          };
        }
      } else if (typeof err === 'string') {
        this.serverError = err;
      }

      this.notify();
      return false;
    }
  };

  getFieldProps = (name: string): FieldRenderProps => {
    const fieldId = `krona-field-${name}`;
    const errorObj = this.errors[name];
    const isFieldTouched = Boolean(this.touched[name]);
    const hasError = Boolean(errorObj && (isFieldTouched || !this.isPristine));
    const formattedErr = hasError ? formatError(errorObj) : undefined;
    const errorId = `${fieldId}-error`;
    const helperId = `${fieldId}-helper`;

    const props: FieldRenderProps = {
      id: fieldId,
      name,
      value: this.values[name] ?? '',
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> | unknown,
      ) => {
        if (e && typeof e === 'object' && 'target' in e) {
          const target = (e as React.ChangeEvent<HTMLInputElement>).target;
          const val = target.type === 'checkbox' ? target.checked : target.value;
          this.setFieldValue(name, val);
        } else {
          this.setFieldValue(name, e);
        }
      },
      onBlur: () => {
        this.setFieldTouched(name, true);
      },
      hasError,
      ref: (el: HTMLElement | null) => {
        this.registerFieldRef(name, el);
      },
    };

    if (formattedErr !== undefined) {
      props.error = formattedErr;
    }
    if (hasError) {
      props['aria-invalid'] = true;
      props['aria-describedby'] = errorId;
    } else {
      props['aria-describedby'] = helperId;
    }

    return props;
  };
}

export function createForm<T extends Record<string, unknown> = Record<string, unknown>>(
  options: UseFormOptions<T> = {},
): FormInstance<T> {
  return new FormStore<T>(options);
}

export function useForm<T extends Record<string, unknown> = Record<string, unknown>>(
  options: UseFormOptions<T> = {},
): FormInstance<T> {
  // Allow headless usage in test runners outside React dispatcher
  try {
    const storeRef = useRef<FormStore<T> | null>(null);
    if (!storeRef.current) {
      storeRef.current = new FormStore<T>(options);
    } else {
      storeRef.current.updateOptions(options);
    }

    const [, setTick] = useState(0);
    useEffect(() => {
      return storeRef.current?.subscribe(() => {
        setTick((t) => t + 1);
      });
    }, []);

    return storeRef.current;
  } catch {
    return new FormStore<T>(options);
  }
}
