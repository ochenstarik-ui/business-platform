import type { ValidationIssue } from './validation.js';

export type PasswordPolicy = {
  readonly minLength: number;
  readonly maxLength: number;
  readonly requireLowercase: boolean;
  readonly requireUppercase: boolean;
  readonly requireDigit: boolean;
  readonly requireSymbol: boolean;
};

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = Object.freeze({
  minLength: 12,
  maxLength: 200,
  requireLowercase: true,
  requireUppercase: true,
  requireDigit: true,
  requireSymbol: false,
});

export function checkPasswordPolicy(
  _password: unknown,
  _options?: {
    readonly policy?: Partial<PasswordPolicy>;
    /** Части личности пользователя: почта, имя, логин. */
    readonly identityParts?: readonly string[];
  },
): readonly ValidationIssue[] {
  throw new Error('не реализовано');
}
