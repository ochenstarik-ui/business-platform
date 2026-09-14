# Возврат на доработку: FND-API-22 (FND-API-22-AMEND: не терять ValidationError на границе HTTP)

Гейт репозитория (`npm test`) **не пройден** (8 тестов упали).

## 1. Контекст: дополнение к заданию FND-API-22-AMEND-keep-validation-error.md

В ветку `pair/unwrap-once` влит `main`, содержащий дополнение от постановщика (`agents/pair/coder-inbox/FND-API-22-AMEND-keep-validation-error.md`):
- Пост-мерж аудит выявил регресс договора ответов: замена `ValidationError` на `Error('paging_failed')` приводит к HTTP 500 вместо HTTP 422 с `{ field, reason }` при негодном вводе вызывающего (например `limit: -1`).
- **Требование постановщика:**
  1. Если `Result` пришёл с ошибкой класса `ValidationError` — бросать именно её как есть, а не подменять на `new Error('paging_failed')`.
  2. Всё, что **не** `ValidationError` (внутренний сбой), по-прежнему уходит наружу как обычная ошибка: `Error('paging_failed')` (HTTP 500, без утечки деталей).
  3. Запись в журнал (`console.error`) остаётся в обоих случаях (`field` и `reason`).
  4. В `history.ts` вернуть явную проверку границы вместо приведения типа `encodeCursor(last.id as Ulid, …)` — вернуть `assertUlid` либо опереться на валидацию внутри `encodeCursor`, гарантируя возврат `ValidationError`.
- Тестировщик обновил тесты в `apps/api/tests/` под требования дополнения: негативные тесты на `limit: -1` теперь строго ожидают `ValidationError` с `{ field: 'limit', reason: 'invalid_limit' }`.

---

## 2. Непройденные тесты (`npm test`)

### 1) `apps/api/tests/companies.test.ts > CompaniesService > re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение класса `ValidationError` с деталями `{ field: 'limit', reason: 'invalid_limit' }`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`. Выброшен обычный `Error('paging_failed')`.

### 2) `apps/api/tests/contacts.test.ts > ContactsService > re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение класса `ValidationError` с деталями `{ field: 'limit', reason: 'invalid_limit' }`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`. Выброшен обычный `Error('paging_failed')`.

### 3) `apps/api/tests/dashboard.test.ts > DashboardService > re-throws ValidationError with field and reason when branchLimit is invalid (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение класса `ValidationError` с деталями `{ field: 'limit', reason: 'invalid_limit' }`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`. Выброшен обычный `Error('paging_failed')`.

### 4) `apps/api/tests/history.test.ts > HistoryService > re-throws ValidationError with field and reason when encodeCursor returns ValidationError (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение класса `ValidationError` с деталями `{ field: 'cursor', reason: 'invalid_ulid' }`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`. Выброшен обычный `Error('paging_failed')`.

### 5) `apps/api/tests/history.test.ts > HistoryService > throws ValidationError when boundary id is invalid and not a valid ULID (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение `ValidationError` при невалидном ULID граничного элемента.
- **Что получили:** `AssertionError: expected undefined to be an instance of ValidationError`. Ошибка не брошена из-за приведения типа `as Ulid` вместо рантайм-валидации.

### 6) `apps/api/tests/orders.test.ts > OrdersService > re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)`
- **Чего ждали:** Брошено исключение класса `ValidationError` с деталями `{ field: 'limit', reason: 'invalid_limit' }`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`. Выброшен обычный `Error('paging_failed')`.

### 7) `apps/api/tests/paging-unwrap.test.ts > unwrapPage > re-throws ValidationError as is when buildPage returns ValidationError (FND-API-22-AMEND)`
- **Чего ждали:** `unwrapPage(err(validationError))` пробрасывает исходный объект `ValidationError`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`.

### 8) `apps/api/tests/paging-unwrap.test.ts > unwrapCursor > re-throws ValidationError as is when encodeCursor returns ValidationError (FND-API-22-AMEND)`
- **Чего ждали:** `unwrapCursor(err(validationError))` пробрасывает исходный объект `ValidationError`.
- **Что получили:** `AssertionError: expected Error: paging_failed to be an instance of ValidationError`.

---

## 3. Что требуется сделать кодеру в `apps/api/src/**`

1. **В общем модуле `apps/api/src/paging-unwrap.ts`**:
   - В функциях распаковки (`unwrapPage`, `unwrapCursor` / внутреннем хелпере):
     - Оставить логирование в `console.error` `{ level: 'error', message: 'paging_failed', field, reason }`.
     - Проверить класс ошибки: если `result.error instanceof ValidationError` — выбросить её **как есть** (`throw result.error`).
     - Если ошибка **не** `ValidationError` (внутренний сбой) — бросить `throw new Error('paging_failed')`.
2. **В `apps/api/src/history.ts`**:
   - Вернуть явную проверку границы перед или внутри `encodeCursor` (например, `assertUlid(last.id)` вместо небезопасного приведения `last.id as Ulid`).
   - Убедиться, что отказ валидации ULID выбрасывает `ValidationError`.
3. **Сохранить инварианты:**
   - Не трогать `apps/api/src/server.ts` (закреплён за `pair3`).
   - Не трогать файлы тестов `tests/**`.
   - Убедиться, что локально `npm test` проходит с 0 фейлов.

---

## 4. Отдельно: замечание аудита по тестам заказов

В `apps/api/tests/orders.test.ts` условие заглушки базы данных успешно возвращено к `sql.includes('FROM orders') && sql.includes('WHERE id = $1')`. Списочные запросы и поиск по первичному ключу снова чётко разграничены.
