/**
 * Domain error hierarchy with stable machine codes from PILOT-1-ERROR-CATALOG.
 * `code` is the public contract; messages are English technical identifiers only
 * (no localized / user-facing copy in the core kernel).
 */

export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'FORBIDDEN';

export type DomainErrorDetails = Readonly<Record<string, unknown>>;

export abstract class DomainError extends Error {
  abstract readonly code: DomainErrorCode;
  readonly details: DomainErrorDetails | undefined;

  protected constructor(code: DomainErrorCode, details?: DomainErrorDetails) {
    super(code);
    this.name = new.target.name;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_ERROR' as const;

  constructor(details?: DomainErrorDetails) {
    super('VALIDATION_ERROR', details);
  }
}

export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND' as const;

  constructor(details?: DomainErrorDetails) {
    super('NOT_FOUND', details);
  }
}

export class ConflictError extends DomainError {
  readonly code = 'CONFLICT' as const;

  constructor(details?: DomainErrorDetails) {
    super('CONFLICT', details);
  }
}

export class ForbiddenError extends DomainError {
  readonly code = 'FORBIDDEN' as const;

  constructor(details?: DomainErrorDetails) {
    super('FORBIDDEN', details);
  }
}
