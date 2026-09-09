# Разбор доработки (rework): API-6 — parseDateRange

- **Задача:** `API-6` (`parseDateRange: безопасный разбор диапазона дат`)
- **Полоса:** `pair3`
- **Ветка:** `pair3/date-range`
- **Дата проверки:** 2026-09-09
- **Проверяющий:** `agy3-test` (тестировщик пары)

## Результаты гейта

- `npm run lint`: **ПРОЙДЕН** (0 ошибок)
- `npm run typecheck`: **ПРОЙДЕН** (0 ошибок)
- `npm run build`: **ПРОЙДЕН** (15 пакетов собраны)
- `npm test`: **НЕ ПРОЙДЕН** (1 failed, 25 passed в `apps/api/tests/date-range.test.ts`)

---

## Непройденные тесты

### 1. `apps/api/tests/date-range.test.ts > parseDateRange unit tests (API-6) > valid ISO-8601 date parsing > parses full ISO-8601 timestamps with timezone offsets`

- **Чего ждал:**
  Успешного разбора полного ISO-8601 таймштампа со смещением часового пояса:
  ```ts
  const query = new URLSearchParams('from=2026-07-01T12:00:00+03:00&to=2026-07-01T15:00:00+03:00');
  const result = parseDateRange(query);
  ```
  - `isOk(result) === true`
  - `result.value.from.toISOString() === '2026-07-01T09:00:00.000Z'`
  - `result.value.to.toISOString() === '2026-07-01T12:00:00.000Z'`

- **Что получил:**
  - `isOk(result) === false`
  - `result.error`:
  ```json
  {
    "name": "ValidationError",
    "code": "VALIDATION_ERROR",
    "details": {
      "field": "from",
      "reason": "invalid_date"
    }
  }
  ```

- **Контекст и примечание:**
  По спецификации задачи API-6 (Требование 1 и отчёт кодера):
  > «Даты — строго ISO-8601 (YYYY-MM-DD или полный ISO)»
  > «Поддерживает полный ISO-8601 таймштамп YYYY-MM-DDTHH:mm[:ss][.sss][Z|±HH:mm]»
  
  При получении параметров через `URLSearchParams` строка со смещением (`+03:00`) в соответствии со стандартом `application/x-www-form-urlencoded` парсится с заменой `+` на пробел (`2026-07-01T12:00:00 03:00`) или передаётся с закодированным плюсом (`%2B03:00`). Реализация в `apps/api/src/date-range.ts` отклоняет такое значение как `invalid_date`.
  Необходимо поддержать валидацию и парсинг смещений таймзон (включая обработку `+` / `%2B` / пробела перед смещением таймзоны) в `apps/api/src/date-range.ts`.
