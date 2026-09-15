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

const LOWERCASE_REGEX = /\p{Ll}/u;
const UPPERCASE_REGEX = /\p{Lu}/u;
const DIGIT_REGEX = /\p{Nd}/u;
const NOT_SYMBOL_REGEX = /[\p{L}\p{N}\p{White_Space}]/u;
const STARTS_WITH_WHITESPACE = /^\p{White_Space}/u;
const ENDS_WITH_WHITESPACE = /\p{White_Space}$/u;

function countCodePoints(str: string): number {
  let count = 0;
  for (const _ of str) {
    count += 1;
  }
  return count;
}

function extractIdentityCandidates(parts: readonly string[]): string[] {
  const candidates: string[] = [];
  for (const rawPart of parts) {
    if (typeof rawPart !== 'string') continue;
    if (rawPart.length === 0) continue;

    const atIndex = rawPart.indexOf('@');
    if (atIndex !== -1) {
      if (countCodePoints(rawPart) >= 3) {
        candidates.push(rawPart);
      }
      const beforeAt = rawPart.slice(0, atIndex);
      if (countCodePoints(beforeAt) >= 3) {
        candidates.push(beforeAt);
      }
    } else {
      if (countCodePoints(rawPart) >= 3) {
        candidates.push(rawPart);
      }
    }
  }
  return candidates;
}

export function resolvePasswordPolicy(
  policy?: Partial<PasswordPolicy>,
): PasswordPolicy {
  let minLength =
    typeof policy?.minLength === 'number' &&
    Number.isSafeInteger(policy.minLength) &&
    policy.minLength >= 0
      ? policy.minLength === 0
        ? 0
        : policy.minLength
      : DEFAULT_PASSWORD_POLICY.minLength;

  let maxLength =
    typeof policy?.maxLength === 'number' &&
    Number.isSafeInteger(policy.maxLength) &&
    policy.maxLength > 0
      ? policy.maxLength
      : DEFAULT_PASSWORD_POLICY.maxLength;

  if (minLength > maxLength) {
    minLength = DEFAULT_PASSWORD_POLICY.minLength;
    maxLength = DEFAULT_PASSWORD_POLICY.maxLength;
  }

  const requireLowercase =
    typeof policy?.requireLowercase === 'boolean'
      ? policy.requireLowercase
      : DEFAULT_PASSWORD_POLICY.requireLowercase;

  const requireUppercase =
    typeof policy?.requireUppercase === 'boolean'
      ? policy.requireUppercase
      : DEFAULT_PASSWORD_POLICY.requireUppercase;

  const requireDigit =
    typeof policy?.requireDigit === 'boolean'
      ? policy.requireDigit
      : DEFAULT_PASSWORD_POLICY.requireDigit;

  const requireSymbol =
    typeof policy?.requireSymbol === 'boolean'
      ? policy.requireSymbol
      : DEFAULT_PASSWORD_POLICY.requireSymbol;

  return Object.freeze({
    minLength,
    maxLength,
    requireLowercase,
    requireUppercase,
    requireDigit,
    requireSymbol,
  });
}

export function checkPasswordPolicy(
  password: unknown,
  options?: {
    readonly policy?: Partial<PasswordPolicy>;
    /** Части личности пользователя: почта, имя, логин. */
    readonly identityParts?: readonly string[];
  },
): readonly ValidationIssue[] {
  if (typeof password !== 'string') {
    return Object.freeze([Object.freeze({ path: 'password', reason: 'not_a_string' })]);
  }

  const resolvedPolicy = resolvePasswordPolicy(options?.policy);

  let length = 0;
  let hasLowercase = false;
  let hasUppercase = false;
  let hasDigit = false;
  let hasSymbol = false;

  for (const ch of password) {
    length += 1;
    if (!hasLowercase && LOWERCASE_REGEX.test(ch)) {
      hasLowercase = true;
    }
    if (!hasUppercase && UPPERCASE_REGEX.test(ch)) {
      hasUppercase = true;
    }
    if (!hasDigit && DIGIT_REGEX.test(ch)) {
      hasDigit = true;
    }
    if (!hasSymbol && !NOT_SYMBOL_REGEX.test(ch)) {
      hasSymbol = true;
    }
  }

  const isEdgeWhitespace =
    STARTS_WITH_WHITESPACE.test(password) || ENDS_WITH_WHITESPACE.test(password);

  let containsIdentity = false;
  if (options?.identityParts && options.identityParts.length > 0) {
    const candidates = extractIdentityCandidates(options.identityParts);
    if (candidates.length > 0) {
      const lowerPassword = password.toLowerCase();
      for (const cand of candidates) {
        if (lowerPassword.includes(cand.toLowerCase())) {
          containsIdentity = true;
          break;
        }
      }
    }
  }

  const issues: ValidationIssue[] = [];

  if (length < resolvedPolicy.minLength) {
    issues.push(Object.freeze({ path: 'password', reason: 'too_short' }));
  }
  if (length > resolvedPolicy.maxLength) {
    issues.push(Object.freeze({ path: 'password', reason: 'too_long' }));
  }
  if (resolvedPolicy.requireLowercase && !hasLowercase) {
    issues.push(Object.freeze({ path: 'password', reason: 'missing_lowercase' }));
  }
  if (resolvedPolicy.requireUppercase && !hasUppercase) {
    issues.push(Object.freeze({ path: 'password', reason: 'missing_uppercase' }));
  }
  if (resolvedPolicy.requireDigit && !hasDigit) {
    issues.push(Object.freeze({ path: 'password', reason: 'missing_digit' }));
  }
  if (resolvedPolicy.requireSymbol && !hasSymbol) {
    issues.push(Object.freeze({ path: 'password', reason: 'missing_symbol' }));
  }
  if (isEdgeWhitespace) {
    issues.push(Object.freeze({ path: 'password', reason: 'edge_whitespace' }));
  }
  if (containsIdentity) {
    issues.push(Object.freeze({ path: 'password', reason: 'contains_identity' }));
  }

  return Object.freeze(issues);
}
