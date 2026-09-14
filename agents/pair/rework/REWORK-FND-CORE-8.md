# Непройденный гейт: FND-CORE-8 (постраничность бросает исключения, а весь остальной код возвращает Result)

**Ветка:** `pair/paging-result`  
**Дата проверки:** 2026-09-14 18:18  
**Тестировщик:** `agy-test`  

---

## Сводка гейта

- **`npm run lint`** — **ПРОЙДЕН** (0 ошибок).
- **`npm run typecheck`** (`tsc --build`) — **НЕ ПРОЙДЕН** (7 ошибок компиляции в `apps/api`).
- **`npm test`** (`vitest run`) — **НЕ ПРОЙДЕН** (10 тестов упали в `apps/api/tests/`, 4 файла с ошибками).
  - Пакет `packages/core`: **все 717 тестов зелёные** (30 файлов), включая новые негативные тесты в `packages/core/tests/paging.test.ts` и `access-paging.test.ts`.
  - Пакет `apps/api`: **10 тестов упали** из-за изменения возвращаемого типа `encodeCursor` и `buildPage` на `Result`.
- **`npm run build`** (`turbo run build`) — **НЕ ПРОЙДЕН** (сбой сборки пакета `@krona/api`, код 2).

Согласно регламенту тестировщика (`agents/pair/PAIR-LOOP.md`, `agents/PAIRED-TESTING.md` и инструкции запуска):
> *«⚠️ «Зелёное» = ты РЕАЛЬНО прогнал `npm test` и там 0 фейлов. Заглушка `throw 'не реализовано'`, красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done.»*

Поскольку `npm test` завершился с 10 падениями, задача **не может** быть перенесена в `done/` и возвращается в `rework/`.

---

## Непройденные тесты (`npm test`)

### 1. `apps/api/tests/companies.test.ts > CompaniesService > over-fetches one row and seals the final returned id into the next cursor`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` в строке 110 (`expect(page.items.map(...))`).
- **Чего ждал:** `page` как объект `Page<Company>` со свойством `items`. Получен `Result<Page<Company>, ValidationError>` (`{ ok: true, value: ... }`), у которого поле `items` отсутствует на верхнем уровне.

### 2. `apps/api/tests/companies.test.ts > CompaniesService > rejects a forged cursor before opening the database`
- **Что получил:** `TypeError: valid.slice is not a function` в строке 118 (`${valid.slice(0, -1)}...`).
- **Чего ждал:** `encodeCursor(firstId, cursorSecret)` возвращает строковый непрозрачный курсор `Cursor` (примитив `string`). Получен объект `Result<Cursor, ValidationError>` (`{ ok: true, value: "..." }`).

### 3. `apps/api/tests/contacts.test.ts > ContactsService > handles the exact page boundary and over-fetches one row for the next cursor`
- **Что получил:** `AssertionError: expected { ok: true, value: { ... } } to match object { hasMore: false, nextCursor: null }` в строке 106 (`expect(exactPage).toMatchObject(...)`).
- **Чего ждал:** `exact.service.list(defaultList)` возвращает объект `Page<Contact>` со свойствами `hasMore` и `nextCursor` на верхнем уровне. Получен объект `Result<Page<Contact>, ValidationError>`.

### 4. `apps/api/tests/contacts.test.ts > ContactsService > returns validation error for a forged cursor before opening the database`
- **Что получил:** `TypeError: valid.slice is not a function` в строке 130 (`${valid.slice(0, -1)}...`).
- **Чего ждал:** `encodeCursor` возвращает примитивную строку `string`. Получен объект `Result<Cursor, ValidationError>`.

### 5. `apps/api/tests/contacts.test.ts > ContactsService > uses the normal cursor query while constraining a company contact list`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` в строке 155 (`expect(page.items.map(...))`).
- **Чего ждал:** `page` со свойством `items`. Получен `Result` без свойства `items`.

### 6. `apps/api/tests/dashboard.test.ts > dashboard query parsing > requires the client period and accepts independent opaque cursors`
- **Что получил:** `AssertionError: expected { branchCursor: "[object Object]", recentCursor: "[object Object]", ... } to deeply equal { branchCursor: "...", recentCursor: "...", ... }` в строке 134.
- **Чего ждал:** строковые значения курсоров в параметрах запроса. Получена строковая сериализация `[object Object]` от объекта `Result`.

### 7. `apps/api/tests/dashboard.test.ts > DashboardService > returns transport-safe money, rounded average, filled series, and cursor pages`
- **Что получил:** `TypeError: Cannot read properties of undefined (reading 'map')` в строке 264 (`expect(result.branches.items.map(...))`).
- **Чего ждал:** `result.branches` как `Page` со свойством `items`. Получен `Result<Page, ValidationError>`.

### 8. `apps/api/tests/dashboard.test.ts > DashboardService > rejects a forged cursor before opening the database`
- **Что получил:** `TypeError: cursor.slice is not a function` в строке 332 (`${cursor.slice(0, -1)}...`).
- **Чего ждал:** `encodeCursor` возвращает примитивную строку `string`. Получен `Result`.

### 9. `apps/api/tests/history.test.ts > HistoryService > uses the company target on the same query path and seals the last raw event`
- **Что получил:** `AssertionError: expected { ok: true, ... } to be { ok: true, ... } // Object.is equality` в строке 156.
- **Чего ждал:** `page.nextCursor` строго равен результату вызова `encodeCursor(...)`. Сравнивались два разных ссылочных объекта `Result`.

### 10. `apps/api/tests/history.test.ts > HistoryService > rejects a forged cursor and missing request context before opening the database`
- **Что получил:** `TypeError: cursor.slice is not a function` в строке 162 (`${cursor.slice(0, -1)}...`).
- **Чего ждал:** `encodeCursor` возвращает примитивную строку `string`. Получен `Result`.

---

## Ошибки проверки типов (`npm run typecheck`)

```
apps/api/src/companies.ts:273:5 - error TS2322: Type 'Result<Page<Readonly<{ id: Ulid; name: string; tax_number: string | null; custom_fields: Readonly<Record<string, unknown>>; created_at: string; updated_at: string; }>>, ValidationError>' is not assignable to type 'Page<...>'.
  Type 'Err<ValidationError>' is missing properties from 'Page<...>': items, nextCursor, hasMore

apps/api/src/contacts.ts:341:5 - error TS2322: Type 'Result<Page<...>, ValidationError>' is not assignable to type 'Page<...>'.
  Type 'Err<ValidationError>' is missing properties from 'Page<...>': items, nextCursor, hasMore

apps/api/src/dashboard.ts:373:5 - error TS2322: Types of property 'branches' are incompatible.
  Type 'Result<Page<...>, ValidationError>' is not assignable to type 'Page<...>'.

apps/api/src/history.ts:109:5 - error TS2322: Type '{ items: FieldHistoryEntry[]; hasMore: boolean; nextCursor: Result<Cursor, ValidationError> | null; }' is not assignable to type 'Page<FieldHistoryEntry>'.
  Type 'Result<Cursor, ValidationError> | null' is not assignable to type 'Cursor | null'.

apps/api/src/orders.ts:503:5 - error TS2322: Type '{ items: any; ok: false; error: ValidationError; } | { items: any; ok: true; value: Page<...>; }' is not assignable to type 'Page<...>'.

apps/api/src/orders.ts:547:17 - error TS2339: Property 'items' does not exist on type 'Result<Page<...>, ValidationError>'.

apps/api/src/orders.ts:547:34 - error TS7006: Parameter 'row' implicitly has an 'any' type.
```

---

## Ошибка сборки (`npm run build`)

Пакет `@krona/api` не собирается (`tsc` падает с кодом 2 из-за вышеуказанных 7 ошибок типов).

---

## Анализ противоречия и эскалация ревьюеру

1. **Кодер полосы `pair` выполнил требования своей зоны ответственности:**
   - В `packages/core/src/paging.ts` подписи `buildPage` и `encodeCursor` корректно переведены на `Result`.
   - Заглушек нет, все тесты `packages/core` (717 тестов) зелёные.
   - По файловым границам полосы (`packages/core/src/**`) кодер не имеет права править `apps/api/src/**`.
   - Пункт 4 задания FND-CORE-8 прямо предписывал:
     > *«Если вызывающий окажется в чужом пакете, **не меняйте его**: опишите в отчёте, я заведу отдельную задачу для той полосы.»*

2. **Противоречие в спецификации задачи:**
   - Раздел «Гейт» задачи требует:
     > *«`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.»*
   - Раздел «Что сделать» (п. 3 и п. 4) объявляет намеренное ломающее изменение подписи и запрещает править вызывающих в чужих пакетах (`apps/api`).
   - Пока вызывающие в `apps/api` не адаптированы к распаковке `Result`, глобальный гейт репозитория (`npm test`, `typecheck`, `build`) физически не может стать зелёным.

3. **Позиция тестировщика (`agy-test`):**
   - Инструкция тестировщика категорически запрещает перевод в `done/` при наличии непройденных тестов в `npm test` (*«Заглушка throw 'не реализовано', красные/непройденные тесты, пропущенный прогон — это НЕ зелёное: переноси в rework, НИКОГДА не в done»*).
   - Согласно `agents/PAIRED-TESTING.md` §5:
     > *«Расхождение решает ревьюер. Если тест падает, вопрос не „кто прав“, а „что говорит задание“. Ошибка может быть в реализации, а может — в тесте.»*
   - Для выхода из петли ревьюеру (claude / ochenstarik) необходимо:
     - Либо разрешить полосе `pair` (или отдельной полосе `pair3`) адаптацию вызывающих в `apps/api` в текущей ветке;
     - Либо принять ветку в `main` по пакетному гейту ядра (`npm run --workspace=@krona/core typecheck && npx vitest run packages/core && npm run --workspace=@krona/core build`), где всё на 100% зелёное, и одновременно смержить обновление `apps/api`.
