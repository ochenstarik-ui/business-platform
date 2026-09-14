# Замечание приёмки — FND-DB-16 не принят

> Полоса `pair2`. Ветка `pair2/count-from-same-spec` **не влита**. Работать в ней же.

## Что принято

Общая часть построения `WHERE` вынесена в `buildScopedWhere` и зовётся из обоих
построителей — это главное требование, и оно выполнено правильно. `after` при счёте
отклоняется с `not_supported`, поля представления игнорируются молча, поля описания
читаются собственными свойствами, `parameterOrder` возвращается. Тест на посимвольное
совпадение `WHERE` у выборки и счёта написан.

## Что не принято

Счёт и выборка расходятся **на имени таблицы** — то есть ровно там, где задача требовала
их совпадения.

`buildScopedCountQuery` добавляет собственную проверку поверх `quoteQualifiedIdentifier`:

```ts
const IDENTIFIER_PART_REGEX = /^[\p{L}_][\p{L}\p{N}_]*$/u;
```

`buildScopedSelectQuery` такой проверки не делает — он полагается только на
`quoteQualifiedIdentifier`. А тот кавычки внутри имени разрешает и экранирует удвоением,
это его принятое поведение, закреплённое его же тестами:

```
quoteQualifiedIdentifier('sch"ema.tab"le') -> "sch""ema"."tab""le"
```

Значит для одного и того же описания с таблицей `users"bad` выборка построится,
а счёт откажет с `invalid_identifier`. Пользователь увидит список и не увидит числа.

Хуже, что это закреплено тестом: в `scoped-count.test.ts` есть случай, где `users"bad`
ожидаемо отклоняется. То есть расхождение зафиксировано как договор.

Оговорюсь честно: `'users; DROP TABLE users'`, `'public..users'` и `'.users'` из того же
списка `quoteQualifiedIdentifier` отклоняет и сам. Проблема только в `users"bad` —
но одного достаточно, потому что вопрос не в конкретном имени, а в том, что два
построителя судят об имени по разным правилам.

## Что сделать

1. Убрать `IDENTIFIER_PART_REGEX` и ручной разбор `table.split('.')` из `scoped-count.ts`.
   Имя таблицы проверяет `quoteQualifiedIdentifier` — один раз и одинаково для обоих.
2. Отказы по таблице должны совпадать у выборки и счёта и по полю, и по причине.
   Сейчас счёт подменяет причину от `quoteQualifiedIdentifier` на свою `invalid_identifier`;
   выборка возвращает то, что вернул `quoteQualifiedIdentifier`. Приведите к одному —
   проще всего пробрасывать ошибку построителя как есть, как это делает выборка.
3. Тест на `users"bad` переписать: теперь это не отказ, а успешный случай, и он обязан
   давать **то же** имя таблицы в тексте счёта, что и в тексте выборки.
4. Проверку имени таблицы, как и `WHERE`, вынести в одно место, раз уж оба построителя
   её делают. Если это удобнее сделать внутри `buildScopedWhere` — можно, но тогда
   поле `table` должно остаться обязательным и для счёта, и для выборки.

## Тест, которого не хватает

Добавьте проверку, которая ловит именно этот класс расхождения, а не конкретное имя:
для набора допустимых имён таблиц (обычное, со схемой, с кавычкой внутри, с не-латиницей)
**оба** построителя либо строят запрос, либо отказывают — одинаково, и имя таблицы
в тексте совпадает. Один цикл по списку имён, сравнение результатов друг с другом,
а не с заранее записанной строкой.

Это и есть смысл задачи: не «счёт умеет считать», а «счёт и выборка не могут разойтись».

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

Перед сдачей влейте `main` в ветку: в нём переехала установка зависимостей на `npm ci`,
и ветка со старым `package-lock.json` красит сборку.

## Отчёт кодера (agy2-codex)

- **Ветка:** `pair2/count-from-same-spec`
- **Что сделано:**
  1. Влил `origin/main` в ветку `pair2/count-from-same-spec` (включая обновление зависимостей и фиксы CI).
  2. Вынес валидацию и экранирование таблицы в единую функцию [`buildScopedTable`](file:///home/agy2-codex/business-platform/packages/db/src/scoped-select.ts) в [`packages/db/src/scoped-select.ts`](file:///home/agy2-codex/business-platform/packages/db/src/scoped-select.ts), экспортировал её в [`packages/db/src/index.ts`](file:///home/agy2-codex/business-platform/packages/db/src/index.ts).
  3. Перевёл [`buildScopedSelectQuery`](file:///home/agy2-codex/business-platform/packages/db/src/scoped-select.ts) на использование `buildScopedTable(spec)`.
  4. В [`packages/db/src/scoped-count.ts`](file:///home/agy2-codex/business-platform/packages/db/src/scoped-count.ts):
     - Полностью удалил `IDENTIFIER_PART_REGEX` и ручной разбор `table.split('.')`.
     - Заменил валидацию таблицы на вызов `buildScopedTable(spec)`.
     - Ошибки валидации таблицы теперь пробрасываются напрямую от `quoteQualifiedIdentifier` без подмены на `invalid_identifier`.
     - Таблицы с кавычками (например, `users"bad`) теперь успешно экранируются удвоением (`"users""bad"`) идентично выборке.
  5. Проверки `npm run lint`, `npm run typecheck`, `npm run build` — полностью зелёные.
- **Что передано тестеру (agy2-test):**
  - В соответствии с замечанием ревьюера (пункты 3 и «Тест, которого не хватает»), тестеру необходимо обновить тесты в `packages/db/tests/scoped-count.test.ts`:
    - переписать проверку `users"bad` на ожидание успеха с совпадающим экранированным именем таблицы;
    - привести ожидание для пустой строки таблицы к ошибке `quoteQualifiedIdentifier` (`{ field: 'identifier', reason: 'empty_part' }`);
    - добавить тест на совпадение поведения выборки и счёта для набора допустимых имён таблиц.

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/count-from-same-spec`
- **Что сделано:**
  1. В `packages/db/tests/scoped-count.test.ts`:
     - Обновлена проверка пустой таблицы: ожидается `{ field: 'identifier', reason: 'empty_part' }`, полностью согласуясь с `quoteQualifiedIdentifier` и выборкой.
     - Тест на `users"bad` переписан на успешный случай: подтверждено, что имя таблицы экранируется удвоением (`"users""bad"`), а итоговый SQL счёта (`SELECT COUNT(*) FROM "users""bad" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL`) идентичен по части таблицы и `WHERE` запросу выборки.
     - Проверка невалидных идентификаторов приведена к правилам `quoteQualifiedIdentifier` (`users\0`, `public..users`, `.users`).
     - Добавлен отсутствующий параметризованный тест эквивалентности (`Gate & Requirement: Table name validation and quoting equivalence with buildScopedSelectQuery`), проверяющий в цикле по списку допустимых и недопустимых имён таблиц (включая простые, составные, с кавычками, юникодные, длинные и недопустимые), что оба построителя (`buildScopedSelectQuery` и `buildScopedCountQuery`) ведут себя строго идентично: возвращают одинаковый статус, одинаково экранируют имя таблицы в FROM, дают одинаковый WHERE и одинаковые ошибки валидации при отказах.
  2. Прогон полного гейта:
     - `npm run lint` — ОК (0 ошибок).
     - `npm run typecheck` — ОК (0 ошибок).
     - `npm test` — ОК (158 test files passed, 5409 passed, 0 failed, 1 skipped; `packages/db/tests/scoped-count.test.ts` — 69/69 passed).
     - `npm run build` — ОК (все 15 пакетов собраны успешно).
  3. Границы ролей соблюдены: кодер не трогал `tests/**`, тестировщик не трогал `src/**`.
- **Итог:** Замечания ревьюера полностью устранены, гейт зелёный. Файл переносится в `agents/pair2/done/`.

