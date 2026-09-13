# FND-DB-5 — buildUpsertQuery: идемпотентная запись для Entity Engine

> Полоса `pair2`. Пакет `packages/db` сейчас без хозяина — он ваш на эту задачу.
> Кодер — `packages/db/src/**`, тестер — `packages/db/tests/**`.
> Импорты только через `@krona/core`, не относительными путями в чужой пакет.

- **Правится:** `packages/db/src/write-query.ts` (добавляется функция, существующие не трогать)
- **Тесты:** `packages/db/tests/write-query.test.ts` (дополняет тестер)

Ориентир — `docs/FOUNDATION-BUILD-PLAN.md`, пункт 4: Entity Engine как рантайм ядра.

## Зачем это нужно

`buildInsertQuery` и `buildUpdateQuery` уже приняты, но между ними дыра: нет способа записать
строку, не зная заранее, существует она или нет. Сейчас вызывающий обязан сначала прочитать,
потом решить, потом записать — и между чтением и записью успевает вклиниться параллельный
запрос. Для Entity Engine, куда значения кастом-полей приходят из очереди и могут доставляться
повторно, это означает либо дубли, либо потерянную запись.

Идемпотентность здесь не украшение: повтор доставки обязан приводить к тому же состоянию,
а не ко второй строке.

## Сигнатура (кодер публикует первым коммитом)

```ts
export interface UpsertQuerySpec {
  readonly table: string;
  /** Колонки для вставки; порядок сохраняется в parameterOrder. */
  readonly columns: readonly string[];
  /** Колонки конфликта (уникальный индекс), непустой список. */
  readonly conflictColumns: readonly string[];
  /**
   * Колонки, обновляемые при конфликте. Пустой список означает DO NOTHING —
   * это разные намерения, и их нельзя смешивать.
   */
  readonly updateColumns: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly returning?: readonly string[];
}

export function buildUpsertQuery(spec: unknown): Result<BuiltQuery, ValidationError>;
```

Возвращаемый тип — уже существующий `BuiltQuery` (`sql` + `parameterOrder`). Новых типов
результата не вводить.

## Требования (тестер проверяет их по этому тексту)

1. Строение и стиль — **как у `buildInsertQuery` в том же файле**. Прочитайте его целиком до
   первой строки кода: таблица через `quoteQualifiedIdentifier`, колонки через `validateColumns`
   с тем же `allowedColumns`, плейсхолдеры через `buildValuesPlaceholders`, `returning` через
   `validateReturning`. Своих способов экранирования не изобретать.
2. `spec` не объект или массив → `err({field:'spec', reason:'invalid_type'})`.
3. `conflictColumns` пустой или не массив → `{field:'conflictColumns', reason:'invalid_type'}`.
   Каждая колонка проходит `quoteIdentifier` и, если задан `allowedColumns`, обязана входить
   в список разрешённых — иначе `column_not_allowed`. Дубль внутри списка → `duplicate_column`.
4. `updateColumns`: каждая колонка так же проверяется и обязана входить в `columns` —
   обновлять то, что не вставляем, бессмысленно и означает ошибку вызывающего
   (`{field:'updateColumns', reason:'unknown_column'}`). Дубль → `duplicate_column`.
5. Пустой `updateColumns` → `ON CONFLICT (...) DO NOTHING`. Непустой →
   `ON CONFLICT (...) DO UPDATE SET "col" = EXCLUDED."col"` через запятую, в порядке
   `updateColumns`. Значения в `SET` берутся **только** из `EXCLUDED`, никаких параметров:
   иначе одно и то же значение уедет в запрос дважды и `parameterOrder` перестанет
   соответствовать SQL.
6. `parameterOrder` содержит ровно `columns` в исходном порядке — столько же элементов,
   сколько плейсхолдеров в `VALUES`. Это инвариант, который обязан быть отдельным тестом.
7. Ни одного имени колонки или таблицы не попадает в SQL без экранирования. Ни одного
   пользовательского значения не попадает в SQL вообще — только плейсхолдеры. Это модуль,
   который строит динамический SQL по описанию сущности: конкатенация сырой строки здесь —
   это внедрение SQL с чужого ввода.
8. Сообщения об ошибках содержат только `{field, reason}` — без имени колонки и без значения.
9. `Object.freeze` результата, вход не мутируется, без `throw` — только `Result`.
10. Существующие `buildInsertQuery` и `buildUpdateQuery` **не переписывать**. Общие помощники
    переиспользовать как есть; если помощнику не хватает возможностей, расширяйте его так,
    чтобы поведение существующих функций не менялось, и отметьте это в отчёте.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны бить по веткам отказа: не объект; пустой `conflictColumns`; колонка конфликта вне
`allowedColumns`; `updateColumns` с колонкой, которой нет в `columns`; дубли в обоих списках;
пустой `updateColumns` даёт `DO NOTHING`; непустой даёт `DO UPDATE SET` с `EXCLUDED`;
совпадение длины `parameterOrder` и числа плейсхолдеров; имя колонки с кавычкой или точкой
внутри не ломает экранирование; `returning` вне `allowedColumns` отвергается.

## Границы

Только `packages/db/src/write-query.ts` плюс экспорт из `packages/db/src/index.ts` и тесты.
Ветка `pair2/upsert-query`.
