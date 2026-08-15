import type { UlidString } from './id.js';

/**
 * Доменное событие для Transactional Outbox / Event Bus.
 * Согласно ADR-004, 12-EVENT-ENGINE, PILOT-1-DOMAIN-EVENTS.md.
 */
export interface DomainEvent<TPayload = unknown> {
  readonly id: UlidString;
  readonly name: string;
  readonly tenantId: UlidString;
  readonly aggregateId: UlidString;
  readonly aggregateType: string;
  readonly payload: TPayload;
  readonly occurredAt: number;
  readonly correlationId?: string | undefined;
  readonly causationId?: string | undefined;
}

export function createDomainEvent<TPayload>(params: {
  id: UlidString;
  name: string;
  tenantId: UlidString;
  aggregateId: UlidString;
  aggregateType: string;
  payload: TPayload;
  occurredAt?: number | undefined;
  correlationId?: string | undefined;
  causationId?: string | undefined;
}): DomainEvent<TPayload> {
  return {
    id: params.id,
    name: params.name,
    tenantId: params.tenantId,
    aggregateId: params.aggregateId,
    aggregateType: params.aggregateType,
    payload: params.payload,
    occurredAt: params.occurredAt ?? Date.now(),
    correlationId: params.correlationId,
    causationId: params.causationId,
  };
}
