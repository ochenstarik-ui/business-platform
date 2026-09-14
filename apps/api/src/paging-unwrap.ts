import {
  decodeCursor as coreDecodeCursor,
  ValidationError,
  type Cursor,
  type Page,
  type Result,
  type Ulid,
} from '@krona/core';

function unwrapPagingResult<T>(result: Result<T, unknown>): T {
  if (!result.ok) {
    const error = result.error;
    let field: unknown;
    let reason: unknown;

    if (typeof error === 'object' && error !== null && 'details' in error) {
      const details = (error as Record<string, unknown>).details;
      if (typeof details === 'object' && details !== null) {
        if (Object.prototype.hasOwnProperty.call(details, 'field')) {
          field = (details as Record<string, unknown>).field;
        }
        if (Object.prototype.hasOwnProperty.call(details, 'reason')) {
          reason = (details as Record<string, unknown>).reason;
        }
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
  cursor: Cursor | string | undefined,
  secret: Uint8Array | string,
): Ulid | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  return unwrapPagingResult(coreDecodeCursor(cursor, secret));
}

export function unwrapDecodedCursor<E = unknown>(cursorResult: Result<Ulid, E>): Ulid {
  return unwrapPagingResult(cursorResult);
}

export const decodePagingCursor = decodeCursor;

