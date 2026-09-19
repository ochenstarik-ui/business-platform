import { ValidationError } from '@krona/core';
import type { InboxIncomingEvent } from './inbox-consumer.js';

/** Входящее событие, ожидающее разбора: от кого (арендатор) и что. */
export interface InboxPendingEvent<TPayload = unknown> {
  readonly tenantId: string;
  readonly event: InboxIncomingEvent<TPayload>;
}

/** Откуда проход берёт входящие. Возвращает не больше `limit` записей. */
export interface InboxSource<TPayload = unknown> {
  pull(limit: number): Promise<readonly InboxPendingEvent<TPayload>[]> | readonly InboxPendingEvent<TPayload>[];
}

export interface InboxQueue<TPayload = unknown> extends InboxSource<TPayload> {
  push(item: InboxPendingEvent<TPayload>): void;
  readonly size: number;
}

function isPendingEvent(value: unknown): value is InboxPendingEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const candidate = value as { readonly tenantId?: unknown; readonly event?: unknown };
  return (
    typeof candidate.tenantId === 'string' &&
    candidate.tenantId.length > 0 &&
    candidate.event !== null &&
    typeof candidate.event === 'object' &&
    !Array.isArray(candidate.event)
  );
}

/**
 * Очередь входящих в памяти процесса: то, что положили `push`, проход
 * забирает `pull` в порядке поступления. Записи, которые не влезли
 * в предел, остаются до следующего прохода.
 */
export function createInboxQueue<TPayload = unknown>(): InboxQueue<TPayload> {
  const items: InboxPendingEvent<TPayload>[] = [];

  return {
    push(item: InboxPendingEvent<TPayload>): void {
      if (!isPendingEvent(item)) {
        throw new ValidationError({ field: 'item', reason: 'invalid_type' });
      }
      items.push(item);
    },
    pull(limit: number): readonly InboxPendingEvent<TPayload>[] {
      const count = Number.isSafeInteger(limit) && limit > 0 ? limit : 0;
      return Object.freeze(items.splice(0, count));
    },
    get size(): number {
      return items.length;
    },
  };
}
