# Возврат на доработку: FND-CORE-8 (Result в постраничности)

- **Ветка:** `pair/paging-result`
- **Дата проверки:** 2026-09-14
- **Статус гейта:** НЕ ПРОЙДЕН
  - `npm run lint` — **ОК** (0 ошибок)
  - `npm run typecheck` — **FAIL** (7 ошибок в `apps/api`)
  - `npm test` — **FAIL** (10 тестов упали в `apps/api`, 152 файла прошли, 5100 тестов прошли)
  - `npm run build` — **FAIL** (сбой сборки пакета `@krona/api`)

Все тесты пакета `packages/core` (30 файлов, 717 тестов, включая новые тесты в `packages/core/tests/paging.test.ts` и `access-paging.test.ts`) полностью зелёные.

Однако глобальный гейт репозитория (`npm run typecheck && npm test && npm run build`) **красный**.

---

## Почему задача не может быть перенесена в `done/`

1. **Регламент приёмки и правила пары (`PAIR-LOOP.md`, `PAIRED-TESTING.md`):**
   - Папка `agents/pair/review/` предназначена **исключительно** для передачи задачи от кодера к тестеру. Ревьюер (`claude`) **не читает** `review/` и не забирает оттуда задачи.
   - Ревьюер забирает задачи **только из `agents/pair/done/`**.
   - Перед вливанием в `main` ревьюер прогоняет гейт и мутационное тестирование. Перенос задачи с красным гейтом в `done/` сломал бы ветку `main`, что заблокировало бы работу всех остальных агентов и пар в монорепозитории.
   - В правилах тестера явно зафиксировано:
     > *«⚠️ „Зелёное“ = ты РЕАЛЬНО прогнал `npm test` и там 0 фейлов. Заглушка `throw 'не реализовано'`, красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*

2. **Конфликт требований задания:**
   - Пункт 4 задания говорит: *«Если вызывающий окажется в чужом пакете, **не меняйте его**: опишите в отчёте, я заведу отдельную задачу для той полосы.»*
   - Раздел «Гейт» задания требует: *«`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.»*
   - Если реализация `buildPage` и `encodeCursor` в `packages/core` ломает вызовы в `apps/api` без обеспечения обратной совместимости, гейт репозитория не может стать зелёным без изменений в `apps/api`.

---

## Непройденные тесты (`npm test`)

### 1. `apps/api/tests/companies.test.ts > CompaniesService > over-fetches one row and seals the final returned id into the next cursor`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` на строке 110: `expect(page.items.map(...))`
- **Чего ждал:** `page` как объект `Page<Company>` со свойством `items`. Получен `Result<Page<Company>, ValidationError>` (`{ ok: true, value: ... }`), у которого нет поля `items` на верхнем уровне.

### 2. `apps/api/tests/companies.test.ts > CompaniesService > rejects a forged cursor before opening the database`
- **Что получил:** `TypeError: valid.slice is not a function` на строке 118: `${valid.slice(0, -1)}...`
- **Чего ждал:** `encodeCursor(firstId, cursorSecret)` возвращает строку (opaque cursor string). Получен объект `Result<Cursor, ValidationError>` (`{ ok: true, value: "..." }`).

### 3. `apps/api/tests/contacts.test.ts > ContactsService > handles the exact page boundary and over-fetches one row for the next cursor`
- **Что получил:** `AssertionError: expected { ok: true, value: { ... } } to match object { hasMore: false, nextCursor: null }`
- **Чего ждал:** `exact.service.list(defaultList)` возвращает объект `Page<Contact>` с полями `hasMore`, `nextCursor` на верхнем уровне. Получен `Result<Page<Contact>, ValidationError>`.

### 4. `apps/api/tests/contacts.test.ts > ContactsService > returns validation error for a forged cursor before opening the database`
- **Что получил:** `TypeError: valid.slice is not a function` на строке 130: `${valid.slice(0, -1)}...`
- **Чего ждал:** `encodeCursor` возвращает строку `string`. Получен `Result<Cursor, ValidationError>`.

### 5. `apps/api/tests/contacts.test.ts > ContactsService > uses the normal cursor query while constraining a company contact list`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` на строке 155: `expect(page.items.map(...))`
- **Чего ждал:** `page` со свойством `items`. Получен `Result` без распаковки.

### 6. `apps/api/tests/dashboard.test.ts > dashboard query parsing > requires the client period and accepts independent opaque cursors`
- **Что получил:** `AssertionError: expected { branchCursor: "[object Object]", recentCursor: "[object Object]", ... } to deeply equal { branchCursor: "...", recentCursor: "...", ... }`
- **Чего ждал:** строковые значения курсоров. Получен строковый каст `[object Object]` от объекта `Result`.

### 7. `apps/api/tests/dashboard.test.ts > DashboardService > returns transport-safe money, rounded average, filled series, and cursor pages`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` на строке 264: `expect(result.branches.items.map(...))`
- **Чего ждал:** `result.branches` как `Page`. Получен `Result<Page, ValidationError>`.

### 8. `apps/api/tests/dashboard.test.ts > DashboardService > rejects a forged cursor before opening the database`
- **Что получил:** `TypeError: cursor.slice is not a function` на строке 332
- **Чего ждал:** `encodeCursor` возвращает строку `string`. Получен `Result`.

### 9. `apps/api/tests/history.test.ts > HistoryService > uses the company target on the same query path and seals the last raw event`
- **Что получил:** `AssertionError: expected { ok: true, ... } to be { ok: true, ... } // Object.is equality`
- **Чего ждал:** `page.nextCursor` строго равен строке `encodeCursor(...)`. Сравнивались два разных ссылочных объекта `Result`.

### 10. `apps/api/tests/history.test.ts > HistoryService > rejects a forged cursor and missing request context before opening the database`
- **Что получил:** `TypeError: cursor.slice is not a function` на строке 162
- **Чего ждал:** `encodeCursor` возвращает строку `string`. Получен `Result`.

---

## Ошибки проверки типов (`npm run typecheck` / `tsc --build`)

```
apps/api/src/companies.ts:273:5 - error TS2322: Type 'Result<Page<Readonly<{ id: Ulid; name: string; tax_number: string | null; custom_fields: Readonly<Record<string, unknown>>; created_at: string; updated_at: string; }>>, ValidationError>' is not assignable to type 'Page<...>'.
apps/api/src/contacts.ts:341:5 - error TS2322: Type 'Result<Page<...>, ValidationError>' is not assignable to type 'Page<...>'.
apps/api/src/dashboard.ts:373:5 - error TS2322: Types of property 'branches' are incompatible.
apps/api/src/history.ts:109:5 - error TS2322: Type 'Result<Cursor, ValidationError> | null' is not assignable to type 'Cursor | null'.
apps/api/src/orders.ts:503:5 - error TS2322: Type Result is not assignable to type Page.
apps/api/src/orders.ts:547:17 - error TS2339: Property 'items' does not exist on type 'Result<Page<...>, ValidationError>'.
apps/api/src/orders.ts:547:34 - error TS7006: Parameter 'row' implicitly has an 'any' type.
```

---

## Ошибка сборки (`npm run build`)

Пакет `@krona/api` не собирается (`tsc` завершается с кодом 2 из-за вышеуказанных ошибок типов).

---

## Варианты решения

1. **Вариант 1 (на стороне `packages/core/src/paging.ts` без изменения `apps/api`):**
   Обеспечить обратную совместимость (runtime + TypeScript):
   - Успешный результат `buildPage` можно реализовать как гибридный объект/перегрузку, удовлетворяющий одновременно интерфейсу `Result<Page<T>, ValidationError>` и `Page<T>` (например, расширив `ok(page)` полями `items`, `nextCursor`, `hasMore`).
   - `encodeCursor` на успешном пути возвращает строковый объект (`String`), расширенный свойствами `Result` (`ok: true`, `value: str`), либо функцию с поддержкой обратной совместимости.
   Это позволит сохранить возврат `Result` для новых потребителей, при этом старые вызывающие в `apps/api` продолжат компилироваться и проходить тесты до их отдельной миграции.

2. **Вариант 2 (через решение постановщика/ревьюера):**
   Если обратная совместимость нежелательна, а ломающее изменение должно быть бескомпромиссным: требуется координация с ревьюером (или расширение границ на адаптацию вызывающих в `apps/api` в текущей ветке).
