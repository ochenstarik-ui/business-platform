/**
 * Platform Block Contract — Entity Index builder.
 * Maps entities to owner modules and tracks configurable entities.
 */

import { type Result, ValidationError } from '@krona/core';

export interface EntityOwner {
  readonly qualified: string;      // '<block>.<Entity>', напр. 'crm.Deal'
  readonly entity: string;         // 'Deal'
  readonly moduleId: string;       // 'ru.krona.crm'
  readonly configurable: boolean;  // можно ли добавлять кастом-поля
}

export interface EntityIndex {
  readonly entities: readonly EntityOwner[];  // по возрастанию qualified
}

export function buildEntityIndex(_manifests: unknown): Result<EntityIndex, ValidationError> {
  throw new Error('не реализовано');
}
