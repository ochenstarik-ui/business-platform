import { ValidationError, type Cursor, type Page, type Result, type Ulid } from '@krona/core';

function unwrapPagingResult<T>(result: Result<T, unknown>): T {
  if (!result.ok) {
    const error = result.error;
    let field: unknown;
    let reason: unknown;

    if (typeof error === 'object' && error !== null && 'details' in error) {
      const details = (error as Record<string, unknown>).details;
      if (typeof details === 'object' && details !== null) {
        field = (details as Record<string, unknown>).field;
        reason = (details as Record<string, unknown>).reason;
      }
    }

    console.error(
      JSON.stringify({
        level: 'error',
        message: 'paging_failed',
        ...(field !== undefined ? { field } : {}),
        ...(reason !== undefined ? { reason } : {}),
      }),
    );

    if (error instanceof ValidationError) {
      throw error;
    }

    throw new Error('paging_failed');
  }
  return result.value;
}

export function unwrapPage<T, E = unknown>(pageResult: Result<Page<T>, E>): Page<T> {
  return unwrapPagingResult(pageResult);
}

export function unwrapCursor<E = unknown>(cursorResult: Result<Cursor, E>): Cursor {
  return unwrapPagingResult(cursorResult);
}

export function decodeCursor(
  cursor: undefined,
  secret: Uint8Array | string,
): undefined;
export function decodeCursor(
  cursor: Cursor | string,
  secret: Uint8Array | string,
): Ulid;
export function decodeCursor(
  cursor: Cursor | string | undefined,
  secret: Uint8Array | string,
): Ulid | undefined;
export function decodeCursor(
  _cursor: Cursor | string | undefined,
  _secret: Uint8Array | string,
): Ulid | undefined {
  throw new Error('не реализовано');
}

export function unwrapDecodedCursor<E = unknown>(_cursorResult: Result<Ulid, E>): Ulid {
  throw new Error('не реализовано');
}
