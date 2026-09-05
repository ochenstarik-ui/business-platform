import type { Cursor, Page, MoneyTransport } from '@krona/core';

export type { Cursor, Page, MoneyTransport };

export interface CursorPaginationParams {
  cursor?: Cursor;
  limit?: number;
}
