import type { Cursor, Page, Result, ValidationError } from '@krona/core';

function unwrapPagingResult<T>(result: Result<T, ValidationError>): T {
  if (!result.ok) {
    const details = result.error.details;
    const field = details?.field;
    const reason = details?.reason;
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'paging_failed',
        ...(field !== undefined ? { field } : {}),
        ...(reason !== undefined ? { reason } : {}),
      }),
    );
    throw new Error('paging_failed');
  }
  return result.value;
}

export function unwrapPage<T>(pageResult: Result<Page<T>, ValidationError>): Page<T> {
  return unwrapPagingResult(pageResult);
}

export function unwrapCursor(cursorResult: Result<Cursor, ValidationError>): Cursor {
  return unwrapPagingResult(cursorResult);
}
