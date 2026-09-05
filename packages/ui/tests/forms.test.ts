import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  Form,
  FormField,
  FormError,
  Input,
  createForm,
  useForm,
  validators,
  formatError,
} from '../src/index.js';

describe('KRONA-DEV-16 Forms & Validation in UI-kit', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Accessibility & ARIA Connections
  // =========================================================================
  describe('Accessibility & ARIA Connections', () => {
    it('connects label, input, and error message via aria-* attributes', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          null,
          React.createElement(
            FormField,
            {
              name: 'email',
              label: 'Email Address',
              error: { code: 'validation.required' },
            },
            React.createElement(Input, null),
          ),
        ),
      );

      // Label links to input via htmlFor
      expect(html).toContain('for="krona-field-email"');
      expect(html).toContain('id="krona-field-email-label"');

      // Input has error aria attributes
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="krona-field-email-error"');

      // Error element has alert role and polite live region
      expect(html).toContain('id="krona-field-email-error"');
      expect(html).toContain('role="alert"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('Поле обязательно для заполнения');
    });

    it('connects helperText via aria-describedby when there is no error', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          null,
          React.createElement(
            FormField,
            {
              name: 'username',
              label: 'Username',
              helperText: 'Enter your public handle',
            },
            React.createElement(Input, null),
          ),
        ),
      );

      expect(html).not.toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="krona-field-username-helper"');
      expect(html).toContain('id="krona-field-username-helper"');
      expect(html).toContain('Enter your public handle');
    });

    it('includes both error and helperText IDs in aria-describedby when both exist', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          null,
          React.createElement(
            FormField,
            {
              name: 'phone',
              label: 'Phone',
              helperText: 'Format: +7...',
              error: { code: 'validation.invalidPhone' },
            },
            React.createElement(Input, null),
          ),
        ),
      );

      expect(html).toContain('aria-describedby="krona-field-phone-error krona-field-phone-helper"');
      expect(html).toContain('id="krona-field-phone-error"');
      expect(html).toContain('id="krona-field-phone-helper"');
      expect(html).toContain('Некорректный номер телефона');
      expect(html).toContain('Format: +7...');
    });

    it('sets aria-required and required classes when field is required', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          null,
          React.createElement(
            FormField,
            { name: 'password', label: 'Password', required: true },
            React.createElement(Input, { type: 'password' }),
          ),
        ),
      );

      expect(html).toContain('aria-required="true"');
      expect(html).toContain('krona-label--required');
    });

    it('supports render-prop pattern with accessible attributes', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          null,
          React.createElement(
            FormField,
            { name: 'customField', label: 'Custom', error: 'validation.required' },
            (fieldProps) =>
              React.createElement('input', {
                id: fieldProps.id,
                name: fieldProps.name,
                'aria-invalid': fieldProps['aria-invalid'],
                'aria-describedby': fieldProps['aria-describedby'],
                defaultValue: '',
              }),
          ),
        ),
      );

      expect(html).toContain('id="krona-field-customField"');
      expect(html).toContain('aria-invalid="true"');
      expect(html).toContain('aria-describedby="krona-field-customField-error"');
    });
  });

  // =========================================================================
  // 2. Validation Rules & Parameter Interpolation
  // =========================================================================
  describe('Validation Rules & Parameter Interpolation', () => {
    it('validates required rule', () => {
      const rule = validators.required();
      expect(rule('', {})).toEqual({ code: 'validation.required' });
      expect(rule('   ', {})).toEqual({ code: 'validation.required' });
      expect(rule(null, {})).toEqual({ code: 'validation.required' });
      expect(rule(undefined, {})).toEqual({ code: 'validation.required' });
      expect(rule([], {})).toEqual({ code: 'validation.required' });

      expect(rule('valid', {})).toBeNull();
      expect(rule(0, {})).toBeNull();
      expect(rule(false, {})).toBeNull();
      expect(rule(['item'], {})).toBeNull();
    });

    it('validates minLength with interpolation parameter', async () => {
      const rule = validators.minLength(5);
      const err = rule('abc', {});
      expect(err).toEqual({ code: 'validation.minLength', params: { min: 5 } });

      await changeLanguage('ru');
      expect(formatError(err)).toBe('Минимальная длина: 5 символов');

      await changeLanguage('en');
      expect(formatError(err)).toBe('Minimum length is 5 characters');

      expect(rule('abcde', {})).toBeNull();
      expect(rule('abcdef', {})).toBeNull();
    });

    it('validates maxLength with interpolation parameter', async () => {
      const rule = validators.maxLength(4);
      const err = rule('12345', {});
      expect(err).toEqual({ code: 'validation.maxLength', params: { max: 4 } });

      await changeLanguage('ru');
      expect(formatError(err)).toBe('Максимальная длина: 4 символов');

      await changeLanguage('en');
      expect(formatError(err)).toBe('Maximum length is 4 characters');

      expect(rule('1234', {})).toBeNull();
    });

    it('validates email format', async () => {
      const rule = validators.email();
      const err = rule('invalid-email', {});
      expect(err).toEqual({ code: 'validation.email' });

      await changeLanguage('ru');
      expect(formatError(err)).toBe('Некорректный адрес электронной почты');

      await changeLanguage('en');
      expect(formatError(err)).toBe('Invalid email address');

      expect(rule('user@example.com', {})).toBeNull();
    });

    it('validates pattern rule', () => {
      const rule = validators.pattern(/^[0-9]{3}$/);
      expect(rule('12', {})).toEqual({ code: 'validation.pattern' });
      expect(rule('1234', {})).toEqual({ code: 'validation.pattern' });
      expect(rule('123', {})).toBeNull();
    });

    it('validates field matching rule (e.g. password & confirmation)', async () => {
      const rule = validators.match('password');
      const allValues = { password: 'secretPassword123' };

      const err = rule('differentPassword', allValues);
      expect(err).toEqual({ code: 'validation.match', params: { target: 'password' } });

      await changeLanguage('ru');
      expect(formatError(err)).toBe('Значения полей должны совпадать');

      await changeLanguage('en');
      expect(formatError(err)).toBe('Fields must match');

      expect(rule('secretPassword123', allValues)).toBeNull();
    });

    it('validates numeric and positive rules', () => {
      const numRule = validators.numeric();
      expect(numRule('not-a-number', {})).toEqual({ code: 'validation.numeric' });
      expect(numRule('42', {})).toBeNull();

      const posRule = validators.positive();
      expect(posRule('-5', {})).toEqual({ code: 'validation.positive' });
      expect(posRule('0', {})).toEqual({ code: 'validation.positive' });
      expect(posRule('10', {})).toBeNull();
    });

    it('composes multiple validators and returns first error', () => {
      const composed = validators.compose(
        validators.required(),
        validators.minLength(3),
        validators.email(),
      );

      expect(composed('', {})).toEqual({ code: 'validation.required' });
      expect(composed('ab', {})).toEqual({ code: 'validation.minLength', params: { min: 3 } });
      expect(composed('abc', {})).toEqual({ code: 'validation.email' });
      expect(composed('abc@test.com', {})).toBeNull();
    });
  });

  // =========================================================================
  // 3. Focus Management on Validation Failure
  // =========================================================================
  describe('Focus Management on Validation Failure', () => {
    it('focuses the first invalid field when form submission fails validation', async () => {
      const focusUsername = vi.fn();
      const focusPassword = vi.fn();

      const mockUsernameEl = { focus: focusUsername } as unknown as HTMLElement;
      const mockPasswordEl = { focus: focusPassword } as unknown as HTMLElement;

      const formInstance = createForm({
        initialValues: { username: '', password: '' },
        rules: {
          username: [validators.required()],
          password: [validators.required()],
        },
      });

      // Register DOM element refs
      formInstance.registerFieldRef('username', mockUsernameEl);
      formInstance.registerFieldRef('password', mockPasswordEl);

      const result = await formInstance.handleSubmit();

      expect(result).toBe(false);
      expect(formInstance.errors['username']).toEqual({ code: 'validation.required' });
      expect(formInstance.errors['password']).toEqual({ code: 'validation.required' });

      // First invalid field received focus
      expect(focusUsername).toHaveBeenCalledTimes(1);
      // Second invalid field was NOT focused
      expect(focusPassword).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 4. Double Submit Prevention
  // =========================================================================
  describe('Double Submit Prevention', () => {
    it('prevents second submission while async onSubmit is in-flight', async () => {
      let resolveSubmit: () => void = () => {};
      const submitPromise = new Promise<void>((resolve) => {
        resolveSubmit = resolve;
      });

      const onSubmit = vi.fn(() => submitPromise);

      const formInstance = createForm({
        initialValues: { title: 'Test' },
        rules: { title: [validators.required()] },
        onSubmit,
      });

      // Trigger first submission
      const firstSubmitPromise = formInstance.handleSubmit();
      expect(formInstance.isSubmitting).toBe(true);

      // Attempt second submission concurrently while first is still pending
      const secondSubmitResult = await formInstance.handleSubmit();
      expect(secondSubmitResult).toBe(false);

      // Complete first submit
      resolveSubmit();
      const firstSubmitResult = await firstSubmitPromise;

      expect(firstSubmitResult).toBe(true);
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(formInstance.isSubmitting).toBe(false);
      expect(formInstance.isSuccess).toBe(true);
    });
  });

  // =========================================================================
  // 5. Server Error Mapping by Machine Code
  // =========================================================================
  describe('Server Error Mapping by Machine Code', () => {
    it('binds field-specific server error by machine code and translates it', async () => {
      const formInstance = createForm({
        initialValues: { email: 'existing@krona.local' },
      });

      // Server returns machine error code
      formInstance.setServerErrors({
        email: 'CRM_DUPLICATE_EMAIL',
      });

      expect(formInstance.errors['email']).toBe('CRM_DUPLICATE_EMAIL');
      expect(formInstance.touched['email']).toBe(true);

      await changeLanguage('ru');
      expect(formatError(formInstance.errors['email'])).toBe(
        'Контакт с таким email уже существует',
      );

      await changeLanguage('en');
      expect(formatError(formInstance.errors['email'])).toBeDefined();
    });

    it('binds array-based server validation errors to respective fields', async () => {
      const formInstance = createForm({
        initialValues: { username: 'john', password: '123' },
      });

      formInstance.setServerErrors([
        { field: 'password', code: 'validation.minLength', params: { min: 8 } },
        { code: 'GENERIC' }, // root error
      ]);

      expect(formInstance.errors['password']).toEqual({
        code: 'validation.minLength',
        params: { min: 8 },
      });
      expect(formInstance.serverError).toEqual({
        code: 'GENERIC',
        params: undefined,
      });

      await changeLanguage('ru');
      expect(formatError(formInstance.errors['password'])).toBe('Минимальная длина: 8 символов');
      expect(formatError(formInstance.serverError)).toBe('Произошла непредвиденная ошибка');
    });

    it('renders FormError alert banner for root server error', () => {
      const formInstance = createForm({
        initialValues: {},
      });

      formInstance.setServerErrors({
        root: 'validation.serverError',
      });

      const html = renderToStaticMarkup(
        React.createElement(
          Form,
          { form: formInstance },
          React.createElement(FormError, { title: 'Server Problem' }),
        ),
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('krona-alert--danger');
      expect(html).toContain('Server Problem');
      expect(html).toContain('Произошла ошибка при обработке данных');
    });
  });

  // =========================================================================
  // 6. Form States Lifecycle (Pristine, Dirty, Submitting, Success, ServerError)
  // =========================================================================
  describe('Form States Lifecycle', () => {
    it('transitions through all 5 form states correctly', async () => {
      const onSubmit = vi.fn(async () => {});

      const form = createForm({
        initialValues: { name: 'Initial' },
        rules: { name: [validators.required()] },
        onSubmit,
      });

      // 1. Pristine / Untouched
      expect(form.isPristine).toBe(true);
      expect(form.isDirty).toBe(false);
      expect(form.isSubmitting).toBe(false);
      expect(form.isSuccess).toBe(false);
      expect(form.serverError).toBeNull();

      // 2. Dirty / Touched
      form.setFieldValue('name', 'Changed');
      expect(form.isPristine).toBe(false);
      expect(form.isDirty).toBe(true);

      // 3. Submitting & Success
      const submitPromise = form.handleSubmit();
      await submitPromise;

      expect(form.isSubmitting).toBe(false);
      expect(form.isSuccess).toBe(true);

      // 4. Server Error
      form.setServerErrors('CUSTOM_SERVER_ERROR');
      expect(form.serverError).toBe('CUSTOM_SERVER_ERROR');

      // 5. Reset restores pristine state
      form.reset();
      expect(form.isPristine).toBe(true);
      expect(form.isDirty).toBe(false);
      expect(form.isSuccess).toBe(false);
      expect(form.serverError).toBeNull();
    });

    it('works with useForm hook inside a React component render', () => {
      const ComponentWithForm = () => {
        const form = useForm({ initialValues: { test: 'value' } });
        return React.createElement(
          Form,
          { form },
          React.createElement(
            FormField,
            { name: 'test', label: 'Test' },
            React.createElement(Input, null),
          ),
        );
      };

      const html = renderToStaticMarkup(React.createElement(ComponentWithForm));
      expect(html).toContain('value="value"');
      expect(html).toContain('krona-form');
    });
  });
});
