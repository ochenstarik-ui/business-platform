import type { ValidatorFn } from './types.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }
  if (typeof value === 'string') {
    return value.trim() === '';
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return false;
}

export const validators = {
  /**
   * Field must not be empty (null, undefined, empty string, or empty array).
   */
  required: (customCode = 'validation.required'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return { code: customCode };
      }
      return null;
    };
  },

  /**
   * String or array length must be at least `min`.
   */
  minLength: (min: number, customCode = 'validation.minLength'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      const length =
        typeof value === 'string' || Array.isArray(value) ? value.length : String(value).length;
      if (length < min) {
        return { code: customCode, params: { min } };
      }
      return null;
    };
  },

  /**
   * String or array length must not exceed `max`.
   */
  maxLength: (max: number, customCode = 'validation.maxLength'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      const length =
        typeof value === 'string' || Array.isArray(value) ? value.length : String(value).length;
      if (length > max) {
        return { code: customCode, params: { max } };
      }
      return null;
    };
  },

  /**
   * Validates standard email address format.
   */
  email: (customCode = 'validation.email'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      if (typeof value !== 'string' || !EMAIL_REGEX.test(value.trim())) {
        return { code: customCode };
      }
      return null;
    };
  },

  /**
   * Validates value against a custom regular expression.
   */
  pattern: (regex: RegExp, customCode = 'validation.pattern'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      if (typeof value !== 'string' || !regex.test(value)) {
        return { code: customCode };
      }
      return null;
    };
  },

  /**
   * Validates that field value matches another field in the form (e.g. password confirmation).
   */
  match: (targetField: string, customCode = 'validation.match'): ValidatorFn => {
    return (value, allValues) => {
      if (isEmpty(value) && isEmpty(allValues[targetField])) {
        return null;
      }
      if (value !== allValues[targetField]) {
        return { code: customCode, params: { target: targetField } };
      }
      return null;
    };
  },

  /**
   * Value must be numeric.
   */
  numeric: (customCode = 'validation.numeric'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      const num = Number(value);
      if (Number.isNaN(num)) {
        return { code: customCode };
      }
      return null;
    };
  },

  /**
   * Value must be a positive number (> 0).
   */
  positive: (customCode = 'validation.positive'): ValidatorFn => {
    return (value) => {
      if (isEmpty(value)) {
        return null;
      }
      const num = Number(value);
      if (Number.isNaN(num) || num <= 0) {
        return { code: customCode };
      }
      return null;
    };
  },

  /**
   * Composes multiple validator functions into a single validator.
   */
  compose: (...ruleList: ValidatorFn[]): ValidatorFn => {
    return (value, allValues) => {
      for (const rule of ruleList) {
        const error = rule(value, allValues);
        if (error) {
          return error;
        }
      }
      return null;
    };
  },
};
