# Возврат на доработку: FND-CORE-8 (постраничность Result и адаптация вызывающих в apps/api)

Гейт репозитория (`npm run lint && npm run typecheck && npm test && npm run build`) **не пройден**.

## 1. Контекст: дополнение к заданию FND-CORE-8-AMEND-callers.md

В ветку влит `main`, содержащий дополнение от постановщика (`agents/pair/coder-inbox/FND-CORE-8-AMEND-callers.md`):
- Постановщик признал несовместимость требований ломающего изменения `buildPage` / `encodeCursor` с запретом правок вне `packages/core`.
- **Границы кодера расширены поимённо** на ровно 5 файлов в `apps/api/src/**`:
  - `apps/api/src/companies.ts`
  - `apps/api/src/contacts.ts`
  - `apps/api/src/dashboard.ts`
  - `apps/api/src/history.ts`
  - `apps/api/src/orders.ts`
  *(Файл `apps/api/src/server.ts` не трогать — он закреплён за полосой `pair3`).*
- Тестировщик обновил тесты этих 5 файлов в `apps/api/tests/**`, где они опирались на старую подпись `encodeCursor` как строки.

---

## 2. Ошибки сборки и проверки типов (`npm run typecheck` / `npm run build`)

Все 7 ошибок вызваны тем, что вызывающие в `apps/api/src/**` пока не адаптированы под возврат `Result` из `buildPage` и `encodeCursor`:

1. **`apps/api/src/companies.ts:273:5`**:
   - `error TS2322`: Type `'Result<Page<...>, ValidationError>'` is not assignable to type `'Page<...>'`.
   - `Type 'Err<ValidationError>' is missing the following properties from type 'Page<...>': items, nextCursor, hasMore`.
2. **`apps/api/src/contacts.ts:341:5`**:
   - `error TS2322`: Type `'Result<Page<...>, ValidationError>'` is not assignable to type `'Page<...>'`.
   - `Type 'Err<ValidationError>' is missing the following properties from type 'Page<...>': items, nextCursor, hasMore`.
3. **`apps/api/src/dashboard.ts:373:5`**:
   - `error TS2322`: Type `'{ ... branches: Result<...>; recent_orders: Result<...>; }'` is not assignable to type `'Readonly<{ ... branches: Page<...>; recent_orders: Page<...>; }>'`.
   - `Types of property 'branches' are incompatible: Type 'Result<Page<...>, ValidationError>' is not assignable to type 'Page<...>'`.
4. **`apps/api/src/history.ts:109:5`**:
   - `error TS2322`: Type `'{ items: FieldHistoryEntry[]; hasMore: boolean; nextCursor: Result<Cursor, ValidationError> | null; }'` is not assignable to type `'Page<FieldHistoryEntry>'`.
   - `Types of property 'nextCursor' are incompatible: Type 'Result<Cursor, ValidationError> | null' is not assignable to type 'Cursor | null'`.
5. **`apps/api/src/orders.ts:503:5`**:
   - `error TS2322`: Type `'{ items: any; ok: false; error: ValidationError; } | { items: any; ok: true; value: Page<...>; }'` is not assignable to type `'Page<...>'`.
6. **`apps/api/src/orders.ts:547:17`**:
   - `error TS2339`: Property `'items'` does not exist on type `'Result<Page<...>, ValidationError>'`.
7. **`apps/api/src/orders.ts:547:34`**:
   - `error TS7006`: Parameter `'row'` implicitly has an `'any'` type.

---

## 3. Непройденные тесты (`npm test`)

### 1) `apps/api/tests/companies.test.ts > CompaniesService > over-fetches one row and seals the final returned id into the next cursor`
- **Чего ждали:** `page` является объектом `Page<CompanyRecord>` со свойством `items` (`expect(page.items.map(...)).toEqual([firstId, secondId])`), `hasMore: true`, `nextCursor: string`.
- **Что получили:** `TypeError: Cannot read properties of undefined (reading 'map')`. `service.list()` вернул `Result<Page<...>, ValidationError>` (`{ ok: true, value: { items: [...], ... } }`) вместо распакованного объекта `Page`. Свойство `page.items` равно `undefined`.

### 2) `apps/api/tests/contacts.test.ts > ContactsService > handles the exact page boundary and over-fetches one row for the next cursor`
- **Чего ждали:** `exactPage` является объектом `Page` и удовлетворяет `{ hasMore: false, nextCursor: null }`, а `exactPage.items` содержит 2 элемента.
- **Что получили:** `exactPage` равен `{ ok: true, value: { hasMore: false, items: [...], nextCursor: null } }`. `AssertionError: expected { ok: true, value: ... } to match object { hasMore: false, nextCursor: null }`.

### 3) `apps/api/tests/contacts.test.ts > ContactsService > uses the normal cursor query while constraining a company contact list`
- **Чего ждали:** `page.items.map((contact) => contact.id)` возвращает `[firstId]`.
- **Что получили:** `TypeError: Cannot read properties of undefined (reading 'map')`, так как `service.listForCompany()` возвращает объект `Result` вместо распакованной `Page`.

### 4) `apps/api/tests/dashboard.test.ts > DashboardService > returns transport-safe money, rounded average, filled series, and cursor pages`
- **Чего ждали:** `result.branches.items.map((branch) => branch.id)` возвращает `[branchId]`.
- **Что получили:** `TypeError: Cannot read properties of undefined (reading 'map')`, так как `result.branches` содержит `Result<Page<...>, ValidationError>` вместо распакованного `Page`.

### 5) `apps/api/tests/history.test.ts > HistoryService > uses the company target on the same query path and seals the last raw event`
- **Чего ждали:** `page.nextCursor` равен строковому значению курсора (`"MDFKMDAwMDAwMDAwMDAwMDAwMDAwMDAwMTA..."`).
- **Что получили:** `page.nextCursor` содержит объект `Result` (`{ ok: true, value: "MDFKMDAw..." }`), так как в `history.ts` результат вызова `encodeCursor` присвоен напрямую в поле без распаковки `Result`.

---

## 4. Что требуется сделать кодеру согласно FND-CORE-8-AMEND-callers.md

В файлах `apps/api/src/companies.ts`, `contacts.ts`, `dashboard.ts`, `history.ts`, `orders.ts`:
1. **Проверять `result.ok`:**
   - Не разворачивать `result.value` молча.
   - Если `!result.ok`: выбросить ошибку внутренней ошибки сервера (HTTP 500 без деталей наружу, логировать `field`/`reason`).
   - Если `result.ok`: вернуть `result.value`.
2. **В `history.ts`:**
   - При кодировании `nextCursor`: проверить результат `encodeCursor`, распаковать `.value` при успехе (или `null`), а при ошибке обработать как внутреннюю ошибку сервера.
3. **Сохранить успешный путь побайтово прежним:**
   - Те же поля ответа, тот же курсор, те же признаки наличия следующей страницы.
4. **Не трогать `apps/api/src/server.ts`** и любые другие файлы за пределами разрешённых пяти.
