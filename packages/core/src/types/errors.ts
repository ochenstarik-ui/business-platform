/**
 * Каталог стандартных ошибок и базовый класс исключений платформы.
 * Согласно PILOT-1-ERROR-CATALOG.md и PILOT-1-DEVELOPMENT-PLAN (F-12).
 */

export interface ErrorDetail {
  readonly field?: string | undefined;
  readonly message: string;
  readonly code?: string | undefined;
}

export class PlatformError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details: readonly ErrorDetail[];
  readonly context?: Record<string, unknown> | undefined;

  constructor(params: {
    code: string;
    message: string;
    statusCode?: number | undefined;
    details?: readonly ErrorDetail[] | undefined;
    context?: Record<string, unknown> | undefined;
  }) {
    super(params.message);
    this.name = 'PlatformError';
    this.code = params.code;
    this.statusCode = params.statusCode ?? 400;
    this.details = Object.freeze(params.details ? [...params.details] : []);
    this.context = params.context;
  }

  toJSON() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}

export class NotFoundError extends PlatformError {
  constructor(message = 'Resource not found', code = 'NOT_FOUND', context?: Record<string, unknown> | undefined) {
    super({ code, message, statusCode: 404, context });
  }
}

export class ValidationError extends PlatformError {
  constructor(message = 'Validation failed', details?: readonly ErrorDetail[] | undefined, context?: Record<string, unknown> | undefined) {
    super({ code: 'VALIDATION_ERROR', message, statusCode: 422, details, context });
  }
}

export class UnauthorizedError extends PlatformError {
  constructor(message = 'Authentication required', code = 'UNAUTHORIZED', context?: Record<string, unknown> | undefined) {
    super({ code, message, statusCode: 401, context });
  }
}

export class ForbiddenError extends PlatformError {
  constructor(message = 'Access denied', code = 'FORBIDDEN', context?: Record<string, unknown> | undefined) {
    super({ code, message, statusCode: 403, context });
  }
}

export class ConflictError extends PlatformError {
  constructor(message = 'Resource conflict', code = 'CONFLICT', context?: Record<string, unknown> | undefined) {
    super({ code, message, statusCode: 409, context });
  }
}
