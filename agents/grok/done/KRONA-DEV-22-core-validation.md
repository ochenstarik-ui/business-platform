# Отчёт: KRONA-DEV-22 — разбор и проверка недоверенных данных (W-22)

- **Задание:** `../inbox/KRONA-DEV-22-core-validation.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-22-core-validation`
- **PR:** https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-22-core-validation
- **Примечание:** ветка запушена; открытие PR через UI/API требует сессии Forgejo (браузер без логина → 404). Ревьюер может открыть PR по compare-ссылке.

## Что сделано

Слой разбора в `@krona/core` (чистые функции, `Result`, без внешних библиотек):

1. **`packages/core/src/validation.ts`**
   - `stringSchema`, `intSchema`, `enumSchema`, `ulidSchema`, `currencyCodeSchema`, `moneyTransportSchema`, `utcInstantSchema`
   - `arraySchema`, `objectSchema`, `optionalSchema`, `parseUnknown`
   - вход `unknown` → типизированное значение или `ValidationError`

2. **Сбор ошибок.** Все неверные поля сразу в `ValidationError.details.issues[]` с путём (`items[2].price`, `currency`, …). Разбор соседних полей не останавливается на первой ошибке.

3. **Неизвестные поля** отвергаются по умолчанию (`unexpected_field`).

4. **Защита:** лимиты `maxDepth` / `maxNodes` (`DEFAULT_PARSE_LIMITS`: 32 / 10_000); ключи `__proto__`, `constructor`, `prototype` → `forbidden_key`.

5. Экспорт из `packages/core/src/index.ts`.
6. Тесты: `packages/core/tests/validation.test.ts`.

### Ответ с несколькими ошибками

`parseUnknown(schema, raw)` возвращает `Err(ValidationError)`. В `error.details.issues` например:

```ts
[
  { path: 'currency', reason: 'invalid_iso4217' },
  { path: 'status', reason: 'invalid_enum' },
  { path: 'items[2].qty', reason: 'int_too_small' },
  { path: 'items[2].price.amount_minor', reason: 'invalid_amount_minor' },
]
```

### `__proto__` в ключе

Объект с собственным ключом `__proto__` (в т.ч. из `JSON.parse`) даёт issue `{ path: '__proto__', reason: 'forbidden_key' }`; значение не применяется к прототипу. То же для `constructor`.

## Как проверено

```text
npx eslint packages/core                         # exit 0
npx tsc --build packages/core                    # exit 0
npx vitest run                                   # 177 passed (11 validation)
npx turbo run build --filter=@krona/core...      # ok
```

## Что не сделано

- Доменные схемы (контакт, заказ) — вне границ задания
- Изменения вне `packages/core/**` (кроме отчёта и `assignments.yaml`)

## Вопросы к приёмке

1. Нужен ли отдельный `nullableSchema` рядом с `optionalSchema`?
2. Устраивает ли путь `(root)` для ошибок на корневом значении?
