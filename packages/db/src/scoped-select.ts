import { type Result, ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';

export interface ScopedSelectSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора; значение подставляется первым параметром. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;

  /**
   * Необязательный маркер/токен курсора постраничности (keyset pagination).
   * Если задан (true, непустая строка или массив колонок),
   * построитель формирует условие курсора в WHERE по колонкам orderBy.
   * Значения курсора в SQL не подставляются, используются сквозные плейсхолдеры.
   *
   * Ошибки:
   * - Одновременно указаны after и offset -> { field: 'after', reason: 'conflicts_with_offset' }
   * - after запрошен без orderBy -> { field: 'orderBy', reason: 'required' }
   * - after запрошен с пустым orderBy -> { field: 'orderBy', reason: 'required' }
   * - Последний ключ orderBy не объявлен уникальным -> { field: 'orderBy', reason: 'last_key_not_unique' }
   * - Смешанные направления сортировки в составном ключе -> { field: 'orderBy', reason: 'mixed_order_directions' }
   * - Колонка курсора вне allowedColumns -> { field: 'after', reason: 'column_not_allowed' }
   */
  readonly after?: boolean | string | readonly string[];

  /**
   * Имя уникальной колонки (tie-breaker, например 'id'), обязанной быть
   * последним ключом сортировки в orderBy при использовании after.
   */
  readonly uniqueKey?: string;

  /**
   * Алиас для uniqueKey: имя уникальной колонки в конце orderBy.
   */
  readonly uniqueColumn?: string;

  /**
   * Флаг явного объявления уникальности последнего ключа в orderBy.
   * По умолчанию false (отказ с reason: 'last_key_not_unique').
   */
  readonly isLastKeyUnique?: boolean;

  /**
   * Список уникальных колонок таблицы в пределах арендатора.
   * Если передан, последний ключ orderBy обязан входить в этот список.
   */
  readonly uniqueColumns?: readonly string[];
}

export interface ScopedSelect {
  readonly sql: string;
  /**
   * Порядок параметров в тексте SQL-запроса:
   * 1. tenantColumn ($1)
   * 2. whereEquals ($2..$k)
   * 3. after cursor columns ($k+1..$n)
   */
  readonly parameterOrder: readonly string[];
}

export function buildScopedSelectQuery(_spec: unknown): Result<ScopedSelect, ValidationError> {
  throw new Error('не реализовано');
}
