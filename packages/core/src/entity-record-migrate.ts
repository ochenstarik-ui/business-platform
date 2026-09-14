import { ValidationError } from './errors.js';
import { type Result } from './result.js';
import { type EntitySchema } from './entity-schema.js';

export interface RecordMigrationLoss {
  readonly key: string;
  /** 'field_removed' | 'type_changed' */
  readonly reason: string;
}

export interface RecordMigration {
  /** Значения, пригодные для новой схемы. */
  readonly values: Readonly<Record<string, string | bigint | boolean>>;
  /** Ключи, перенесённые без изменений. */
  readonly carried: readonly string[];
  /** Что будет потеряно, если применить миграцию. */
  readonly losses: readonly RecordMigrationLoss[];
  /** Поля новой схемы, обязательные и незаполненные: запись не пройдёт проверку. */
  readonly requiresValue: readonly string[];
  /** true, если применение безопасно: losses и requiresValue пусты. */
  readonly safe: boolean;
}

export function migrateEntityRecord(
  _previous: EntitySchema,
  _next: EntitySchema,
  _values: unknown,
): Result<RecordMigration, ValidationError> {
  throw new Error('не реализовано');
}
