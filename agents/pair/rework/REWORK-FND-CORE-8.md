# Возврат на доработку: FND-CORE-8 (Result в постраничности)

- **Ветка:** `pair/paging-result`
- **Дата проверки:** 2026-09-14
- **Статус гейта:** НЕ ПРОЙДЕН
  - `npm run lint` — **ОК** (0 ошибок)
  - `npm run typecheck` — **FAIL** (7 ошибок в `apps/api`)
  - `npm test` — **FAIL** (10 тестов упали в `apps/api`, 152 файла прошли, 5100 тестов прошли)
  - `npm run build` — **FAIL** (сбой сборки пакета `@krona/api`)

Все тесты пакета `packages/core` (30 файлов, 717 тестов, включая новые тесты в `packages/core/tests/paging.test.ts` и `access-paging.test.ts`) полностью зелёные.

Однако глобальный гейт репозитория (`npm run typecheck && npm test && npm run build`) красный из-за вызывающих в `apps/api`, использующих старые сигнатуры `buildPage` и `encodeCursor`. По правилу PAIRED-TESTING и регламенту пары задача возвращается в `rework/`.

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
- **Чего ждал:** `exact.service.list(defaultList)` возвращает объект `Page<Contact>`. Получен `Result<Page<Contact>, ValidationError>`.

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

## Контекст для ревьюера и кодера

В пункте 4 задания сказано:
> *«Все вызывающие в репозитории привести к новой подписи. Найдите их сами — `git grep -n 'buildPage\|encodeCursor'` — и перечислите в отчёте, что правили. Если вызывающий окажется в чужом пакете, **не меняйте его**: опишите в отчёте, я заведу отдельную задачу для той полосы.»*

В то же время в гейте указано:
> *«`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.»*

Так как вызывающие в `apps/api` не правились (в соответствии с границами задания), общий гейт репозитория красный. Для перевода в `done` требуется либо:
1. Разрешение на адаптацию вызывающих в `apps/api` в рамках этой ветки; либо
2. Обратно-совместимое поведение `encodeCursor` / адаптация сигнатур; либо
3. Решение ревьюера по координации задач.
