# FND-DB-10 — запись без арендатора: обновление и удаление

> Полоса `pair2`. Пакет `packages/db` — ваш.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`.

- **Новый файл:** `packages/db/src/scoped-write.ts`
- **Тесты:** `packages/db/tests/scoped-write.test.ts` (пишет тестер)

Продолжение принятой FND-DB-9. Там закрыли выборку; здесь — запись.

## Зачем это нужно

Забытый арендатор в выборке показывает лишнее. Забытый арендатор в **обновлении или удалении**
меняет и стирает данные чужой организации. Первое — утечка, второе — потеря, и восстанавливать
её будет владелец сервиса из резервной копии, объясняя клиенту, почему пропали его записи.

`buildUpdateQuery` и `buildDeleteQuery` приняты и работают, но об арендаторе не знают. Нужны
обёртки, в которых колонка арендатора — обязательное поле описания, как в `buildScopedSelectQuery`.

## Сигнатуры (кодер публикует первым коммитом)

```ts
import { type Result, ValidationError } from '@krona/core';

export interface ScopedUpdateSpec {
  readonly table: string;
  readonly setColumns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  readonly whereEquals?: readonly string[];
  readonly returning?: readonly string[];
}

export interface ScopedDeleteSpec {
  readonly table: string;
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО и непусто — см. требование 4. */
  readonly whereEquals: readonly string[];
  readonly returning?: readonly string[];
}

export interface ScopedWrite {
  readonly sql: string;
  readonly parameterOrder: readonly string[];
}

export function buildScopedUpdateQuery(spec: unknown): Result<ScopedWrite, ValidationError>;
export function buildScopedDeleteQuery(spec: unknown): Result<ScopedWrite, ValidationError>;
```

## Требования (тестер проверяет их по этому тексту)

1. Строить на принятых кирпичах: `buildTenantScope`, `buildUpdateQuery`/`buildDeleteQuery`,
   `buildWhereEquals`, `quoteQualifiedIdentifier`. Своей сборки SQL не писать.
2. `tenantColumn` отсутствует, не строка, пустая или с пробелами по краям →
   `{field:'tenantColumn', reason:'required'}`. Не входит в `allowedColumns` →
   `column_not_allowed`. Продублирована в `whereEquals` → `tenant_column_duplicated`.
   Те же коды, что в FND-DB-9: вызывающий не должен угадывать, чем отличается чтение от записи.
3. Условие арендатора идёт **первым** в `WHERE` и получает `$1`. В `UPDATE` значения `SET`
   нумеруются **до** условий — сначала `SET`, потом `WHERE`; `parameterOrder` обязан
   соответствовать этому порядку, и на это нужен отдельный тест. Ошибка здесь означает,
   что значение одного поля уедет в условие другого.
4. **`whereEquals` у удаления обязателен и непуст** → иначе
   `{field:'whereEquals', reason:'required'}`. Удаление с одним лишь условием по арендатору
   стирает **все** данные организации разом. Такая операция бывает нужна, но она не должна
   получаться случайно из пустого списка — для неё пусть будет отдельный явный вызов, когда
   понадобится.
5. `setColumns` у обновления непуст и все колонки из `allowedColumns`; `tenantColumn` в
   `setColumns` **запрещена** → `{field:'setColumns', reason:'tenant_column_immutable'}`.
   Смена арендатора у строки — это передача записи чужой организации; если такое когда-нибудь
   понадобится, это будет отдельная осознанная операция, а не побочный эффект обновления.
6. `WHERE` присутствует всегда. Значения в SQL не попадают — только плейсхолдеры.
7. Ошибка содержит только `{field, reason}` — без имени колонки и без значения.
8. Результат заморожен, вход не мутируется, `throw` нет — только `Result`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа для **обеих** функций: `tenantColumn` отсутствует, пустой,
вне списка, продублирован; `setColumns` пуст; `tenantColumn` в `setColumns`; `whereEquals`
у удаления пуст и отсутствует; нумерация плейсхолдеров в `UPDATE` при одном и двух `SET`
и одном-двух условиях; `parameterOrder` совпадает с порядком в SQL; `WHERE` есть всегда;
результат заморожен.

Отдельный тест-инвариант на обе функции: **нет сочетания входных данных, при котором в SQL
отсутствует условие по `tenantColumn`**.

## Границы

Только `packages/db/src/scoped-write.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
`write-query.ts`, `delete-query.ts`, `tenant-scope.ts`, `scoped-select.ts` **не менять**.
Ветка `pair2/scoped-write`.
