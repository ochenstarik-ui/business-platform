# Отчёт: FND-CORE-1 — coerceFieldValue

- **Задание:** `../inbox/FND-CORE-1-coerce-field-value.md`
- **Ветка:** `grok/field-coerce`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу CRON-AUTONOMY)
- **Доска:** foundation-задача — в `agents/assignments.yaml` не регистрировал (по тексту задания)

## Файлы
- `packages/core/src/field-coerce.ts` — реализация
- `packages/core/src/index.ts` — экспорт `coerceFieldValue` / `CoreFieldType`
- `packages/core/tests/field-coerce.test.ts` — 20 тестов
- `VALIDATION-REPORT.md` — пересчёт статистики

## Сделано
- Коэрция `raw: string` по `CoreFieldType` через `Result` / `ValidationError`, без `throw` на ожидаемом вводе.
- `text` → `ok(raw)` (пустая строка допускается).
- `integer` / `money` → только `^[+-]?\d+$` → `bigint` (без `Number` / `parseFloat` / `toFixed`).
- `boolean` → `true/1/yes/on` и `false/0/no/off` (регистронезависимо).
- `date` → строгий `YYYY-MM-DD` + проверка гражданского календаря → нормализованная строка.
- `datetime` → ISO-8601 с таймзоной (`Z` или `±HH:MM`) → `toISOString()`.
- `json` → `JSON.parse` в try/catch; успех возвращает исходную строку; в ошибку ввод не отражается.
- Пустая строка (кроме `text`) → `err(reason:'empty')`; неизвестный тип → `err(field:'type', reason:'unknown_type')`.

## Гейт
- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 2906 passed, 1 skipped
- `npm run build` — 15/15 пакетов ок

## Примечание
В inbox ещё лежит `ЗАМЕЧАНИЕ-ПРИЁМКИ-contract-imports.md`, но одноимённый отчёт в `done/` уже есть и ветки `grok/resolve-load-order` / `grok/validate-manifest` уже на `@krona/core` — эту доработку повторно не брал.
