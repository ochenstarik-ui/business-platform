export interface InboxDbClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null } | readonly Row[]>;
}

export interface InboxIncomingEvent<TPayload = unknown> {
  readonly idempotencyKey: string;
  readonly eventType: string;
  readonly payload?: TPayload;
  readonly content?: TPayload;
  readonly body?: TPayload;
  readonly data?: TPayload;
  readonly id?: string;
  readonly tenantId?: string;
  readonly idempotency_key?: string;
  readonly event_type?: string;
  readonly tenant_id?: string;
  readonly [key: string]: unknown;
}

export type InboxEventHandler<TPayload = unknown> = (
  event: InboxIncomingEvent<TPayload>,
  db: InboxDbClient,
) => Promise<unknown> | unknown;

export interface InboxConsumerOptions<TPayload = unknown> {
  readonly db: InboxDbClient;
  readonly tenantId: string;
  readonly consumer: string;
  readonly handler: InboxEventHandler<TPayload>;
  readonly event?: InboxIncomingEvent<TPayload>;
  readonly idempotencyKey?: string;
  readonly eventType?: string;
  readonly payload?: TPayload;
  readonly content?: TPayload;
  readonly tenant_id?: string;
  readonly consumer_name?: string;
  readonly consumerName?: string;
  readonly idempotency_key?: string;
  readonly event_type?: string;
}

export type InboxOutcome = 'processed' | 'replay' | 'conflict' | 'failed';

export interface InboxProcessResult {
  readonly outcome: InboxOutcome;
  readonly status: InboxOutcome;
  readonly idempotencyKey: string;
  readonly ok: boolean;
  readonly success: boolean;
  readonly decision?: 'accept' | 'replay' | 'conflict';
  readonly error?: unknown;
  readonly errorKind?: 'handler_error' | 'conflict' | 'db_error' | 'validation_error' | string;
}

export async function consumeInboxEvent<TPayload = unknown>(
  _options: InboxConsumerOptions<TPayload>,
  _event?: InboxIncomingEvent<TPayload>,
): Promise<InboxProcessResult> {
  throw new Error('не реализовано');
}

export const processInboxEvent = consumeInboxEvent;
export const handleInboxEvent = consumeInboxEvent;
export const receiveInboxEvent = consumeInboxEvent;
