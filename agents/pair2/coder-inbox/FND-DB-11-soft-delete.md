# FND-DB-11 — мягкое удаление: модель его ждёт, строителя нет

> Полоса `pair2`. Пакет `packages/db` — ваш.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/db/src/soft-delete.ts`
- **Тесты:** `packages/db/tests/soft-delete.test.ts` (пишет тестер)

## Зачем это нужно

`packages/core/src/field-definition.ts` держит `deleted_at` в списке зарезервированных
системных полей — наравне с `id`, `tenant_id`, `created_at`. То есть модель данных
рассчитывает на мягкое удаление.

А в `packages/db` о нём нет ни строки: поиск по пакету не находит `deleted_at` вовсе.
Принятый в прошлой задаче `buildScopedDeleteQuery` собирает настоящий `DELETE FROM`.

Отсюда расхождение, которое рано или поздно выстрелит: вызывающий, глядя на модель,
ожидает, что запись помечается удалённой и её можно восстановить, а получает физическое
стирание. Вместе со строкой уходит история: журнал аудита ссылается на записи по
идентификаторам, и после `DELETE` эти ссылки указывают в пустоту. Восстанавливать придётся
из резервной копии, объясняя клиенту, почему пропала переписка за месяц.

## Сигнатура (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export interface SoftDeleteSpec {
  readonly table: string;
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  /** Колонка отметки удаления, обычно 'deleted_at'. ОБЯЗАТЕЛЬНО. */
  readonly deletedAtColumn: string;
  /** ОБЯЗАТЕЛЬНО и непусто — как у жёсткого удаления. */
  readonly whereEquals: readonly string[];
  readonly returning?: readonly string[];
}

export interface SoftDelete {
  readonly sql: string;
  /** Порядок: отметка времени, затем арендатор, затем условия. */
  readonly parameterOrder: readonly string[];
}

export function buildSoftDeleteQuery(spec: unknown): Result<SoftDelete, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Строить на принятых кирпичах: `buildTenantScope`, `buildWhereEquals`,
   `quoteQualifiedIdentifier`, `quoteIdentifier`. Своей сборки SQL не писать.
2. Результат — **`UPDATE`**, а не `DELETE`: `UPDATE <table> SET "deleted_at" = $1 WHERE ...`.
   Значение отметки времени приходит **параметром**, не подставляется функцией:
   ни `NOW()`, ни `CURRENT_TIMESTAMP`, ни `Date.now()`. Время задаёт вызывающий — иначе
   результат перестанет быть воспроизводимым, а тесты станут зависеть от момента запуска.
3. `tenantColumn` и `deletedAtColumn` обязательны, обе должны входить в `allowedColumns`.
   Отсутствие → `{field:<имя>, reason:'required'}`, вне списка → `column_not_allowed`.
4. `whereEquals` обязателен и непуст → иначе `{field:'whereEquals', reason:'required'}`.
   Причина та же, что у жёсткого удаления: одно условие по арендатору пометило бы удалёнными
   **все** записи организации разом.
5. `deletedAtColumn` **запрещена** в `whereEquals` →
   `{field:'whereEquals', reason:'deleted_at_in_where'}`. Фильтровать по отметке удаления
   внутри самого удаления бессмысленно и обычно означает ошибку вызывающего.
   `tenantColumn` в `whereEquals` — как раньше, `tenant_column_duplicated`.
6. Порядок параметров строго: отметка времени, затем арендатор, затем `whereEquals` в
   исходном порядке. `parameterOrder` обязан ему соответствовать — отдельный тест.
7. `WHERE` содержит условие по арендатору **всегда** и первым среди условий.
8. Ошибка содержит только `{field, reason}` — без имени колонки и без значения.
9. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.

## Что в эту задачу НЕ входит

Исключение уже помеченных удалёнными строк из выборок (`WHERE deleted_at IS NULL`) —
**отдельная задача**. Не трогайте `scoped-select.ts` и `count-query.ts`: они приняты,
и менять их поведение здесь означало бы смешать две разные правки в одной приёмке.
Отметьте в отчёте, что без этого второго шага мягко удалённые строки продолжат
попадать в выборки — я заведу следующую задачу.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект; отсутствие и пустота `tenantColumn` и
`deletedAtColumn`; любая из них вне `allowedColumns`; пустой и отсутствующий `whereEquals`;
`deletedAtColumn` в `whereEquals`; `tenantColumn` в `whereEquals`; нумерация параметров при
одном и двух условиях; `parameterOrder` совпадает с порядком в SQL; в SQL нет `DELETE`;
в SQL нет `NOW()` и `CURRENT_TIMESTAMP`; результат заморожен.

## Границы

Только `packages/db/src/soft-delete.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
Ветка `pair2/soft-delete`.
