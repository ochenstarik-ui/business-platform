import type { Cursor, Page, Result, ValidationError } from '@krona/core';

export function unwrapPage<T>(_pageResult: Result<Page<T>, ValidationError>): Page<T> {
  throw new Error('не реализовано');
}

export function unwrapCursor(_cursorResult: Result<Cursor, ValidationError>): Cursor {
  throw new Error('не реализовано');
}
