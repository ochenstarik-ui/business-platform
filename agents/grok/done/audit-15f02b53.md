# Post-merge audit — grok — 15f02b53

- **Аналитик:** grok
- **Диапазон:** `013ab5a2c10d21fea4b81a8080cde48508ddacb0..15f02b5389e3aa2fe0dc15756239c17df8147843`
- **Короткий SHA:** `15f02b53`
- **Merge tip:** 15f02b5 — Merge PR #210 `feat(config): validateSettingsValues (FND-CFG-2)` from `pair2/settings-values`
- **Объём diff:** `packages/config/src/settings-values.ts` (+239), экспорт в `index.ts`, тесты `settings-values.test.ts` (+640), chore done-note pair2
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор `git diff` + статический разбор тестов; peer-отчёты других аналитиков до выводов не читались

## Находки

### 1. Низкая — date/datetime валидируются только regex-ом формата, не календарём

**Суть:** `DATE_REGEX` / `DATETIME_REGEX` принимают синтаксически «похожие» строки с невозможными компонентами (`2026-13-45`, `2026-02-30`, `2026-09-12T99:99`, offset `+99:99`). Это соответствует букве FND-CFG-2 (только pattern), но результат помечается как провалидированные settings values — потребители могут сохранить мусорные даты без второй проверки.
**Место:** `packages/config/src/settings-values.ts:19-20`, ветки `date`/`datetime` ~148–170; тесты принимают только «хорошие» примеры и не бьют невозможные календарные значения (`packages/config/tests/settings-values.test.ts` ~317–364).
**Сценарий отказа:** tenant сохраняет `launch_date=2026-13-45` через settings API → ok → UI/отчёты/сортировки по дате ломаются или молча искажают порядок; timezone-независимый string path это не ловит.
**Уверенность:** подтверждено (regex + probe)
**Severity:** низкая (спека так задана; residual для storage/UI слоя)

### 2. Низкая — `required` multiselect допускает пустой массив

**Суть:** для `required: true` проверяется только наличие ключа. Пустой `[]` проходит (явно зафиксировано тестом). Семантика «обязательное поле» ≠ «хотя бы одно значение».
**Место:** `packages/config/src/settings-values.ts` ветка `multiselect` ~188–208; тест `accepts array of strings…` с `{ tags: [] }` — `packages/config/tests/settings-values.test.ts:441-442`.
**Сценарий отказа:** схема помечает tags required; клиент шлёт `tags: []` → ok → бизнес-правило «нужен хотя бы один тег» не enforced на границе config.
**Уверенность:** подтверждено
**Severity:** низкая (соответствует текущей спеке/тестам; gap продукта)

### 3. Низкая / подозрение — битые `options` в схеме маскируются как `invalid_type` на `values`

**Суть:** `(field.options ?? []).map((opt) => opt.value)` без проверки формы `opt`. Если в нормализованной схеме окажется `null`/не-объект в `options`, throw ловится внешним `catch` → `err({ field: 'values', reason: 'invalid_type' })` вместо ошибки по ключу поля. Нормальный путь через `normalizeSettingsSchema` должен отсечь это, но runtime-защита здесь грубая.
**Место:** `packages/config/src/settings-values.ts:175`, `:192`, outer catch `:236-237`
**Сценарий отказа:** повреждённый/частично собранный schema descriptor → вызывающий код видит generic invalid_type на `values`, а не поле select/multiselect.
**Уверенность:** подозрение (нужен malformed schema в обход нормализатора)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint / integer

- `money`: только строка `^\d+$` (неотрицательные минорные единицы); `integer`: `^-?\d+$`.
- В diff нет `Number` / `parseFloat` / `parseInt` / `toFixed` на money/integer path — значения остаются строками до слоя хранения (как требует FND-CFG-2).
- Тесты бьют негатив, decimals, плюс-знак, numeric literals, пустую строку; huge digit strings сохраняются без precision loss.

### Изоляция / SQL / RLS / секреты / XSS / ReDoS

- Diff только `packages/config` (+ agents chore). SQL/RLS/auth/sessions нет.
- Секретов в diff нет. Ошибки несут только `{ field, reason }` без сырого value.
- XSS UI/локали в diff нет; datetime хранится как строка без `new Date()` / host TZ — без зависимости от пояса хоста.
- Регекспы линейные; критичного ReDoS-паттерна не видно.

### Prototype safety

- `Object.keys` + `hasOwn` / `Object.defineProperty` для записи; inherited props игнорируются (есть тест).
- Экспорт только в server `index.ts`, не в `index.browser.ts` — ок для `@krona/core`.

### Вакуумные тесты / регрессии

- В `settings-values.test.ts` нет `skip` / `it.fails` / `xit` / `todo` (статический разбор).
- Покрытие мутационно-чувствительное по типам, unknown_key, required, options, json, immutability.
- Outer `catch` в реализации — осознанный Result-path, не проглоченная ошибка без сигнала.
- Новая поверхность; регрессий чужого кода в диапазоне нет.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-15f02b53` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-15f02b53.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) опционально усилить date/datetime календарной проверкой или явно документировать «format-only» для потребителей; (2) решить, должен ли required multiselect отвергать `[]`; (3) защитить map по options от null-элементов field-specific ошибкой |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 1          |

Код приложения не менялся. PR не открывался.
