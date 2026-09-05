import React, { forwardRef } from 'react';
import { FormContext } from '../form/FormContext.js';
import type { FormInstance, UseFormOptions } from '../form/types.js';
import { useForm } from '../form/useForm.js';

export interface FormProps<
  T extends Record<string, unknown> = Record<string, unknown>,
> extends Omit<React.FormHTMLAttributes<HTMLFormElement>, 'onSubmit' | 'children'> {
  form?: FormInstance<T> | undefined;
  onSubmit?: ((values: T) => Promise<void> | void) | undefined;
  className?: string | undefined;
  children?: React.ReactNode | ((form: FormInstance<T>) => React.ReactNode) | undefined;
}

export const Form = forwardRef<HTMLFormElement, FormProps<Record<string, unknown>>>(function Form(
  { form: externalForm, onSubmit, className = '', children, ...rest },
  ref,
) {
  const formOptions: UseFormOptions<Record<string, unknown>> = {};
  if (onSubmit) {
    formOptions.onSubmit = onSubmit;
  }
  const internalForm = useForm(formOptions);
  const form = externalForm || internalForm;

  const handleFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (form.isSubmitting) {
      return;
    }
    await form.handleSubmit(e);
  };

  const formClassNames = [
    'krona-form',
    form.isSubmitting ? 'krona-form--submitting' : '',
    form.isDirty ? 'krona-form--dirty' : 'krona-form--pristine',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <FormContext.Provider value={form}>
      <form ref={ref} noValidate onSubmit={handleFormSubmit} className={formClassNames} {...rest}>
        {typeof children === 'function' ? children(form) : children}
      </form>
    </FormContext.Provider>
  );
});
