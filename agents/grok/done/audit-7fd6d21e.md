# Post-merge audit — grok — 7fd6d21e

- **Аналитик:** grok
- **Диапазон:** `cafe2239367de4a26dffe553d29a8fd401f13894..7fd6d21e94981f81cc0e6e456ac218376f93c54e`
- **Короткий SHA:** `7fd6d21e`
- **Merge tip:** 7fd6d21e — Merge #244 Entity Engine inbox (поля/колонки/снимок); в диапазоне также #243 `formatFieldValue` (FND-CORE-2)
- **Объём code diff:** `packages/core/src/field-format.ts` (+export в `index.ts`), `packages/core/tests/field-format.test.ts`; agents chore (FND-CORE-2 done, FND-CORE-3 / FND-DB-4 / FND-API-10 inbox) + VALIDATION-REPORT
- **Дата:** 2026-09-14 (UTC+7 / Asia/Novosibirsk)
- **Инструменты:** ручной разбор `git diff` диапазона; статический разбор тестов; probe календарной логики (plain JS, зеркало реализации); `vitest run packages/core/tests/field-format.test.ts` — 35/35 pass; semgrep OSS (--config=auto) по `field-format.ts` — без находок

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — календарная валидация date/datetime не покрыта мутационно-чувствительными тестами

**Суть:** реализация `formatFieldValue` для `date`/`datetime` делает UTC-календарную проверку через `setUTCFullYear` (отсекает `2024-02-30`, `2024-04-31`, невисокосный `2023-02-29`). Для `datetime` это критично: `Date.parse('2024-02-30T12:00:00Z')` в JS **не** NaN (ролл в 1 марта), поэтому без календарного probe невалидная дата прошла бы. Тесты `field-format.test.ts` проверяют только форматные отказы (`2024-1-2`, `02/01/2024`, `T25:00:00`, non-ISO) и **не** содержат невозможных календарных дат. Удаление/ослабление probe не сломало бы текущий suite.
**Место:** `packages/core/src/field-format.ts:64-83` (date), `:88-114` (datetime calendar); пробел в `packages/core/tests/field-format.test.ts` (секции date/datetime rejects) — сравн. с `packages/core/tests/field-coerce.test.ts:80-81` где `2024-02-30` уже есть для coerce date
**Сценарий отказа:** регрессия убирает calendar probe → `formatFieldValue('2024-02-30', 'date')` / `'2024-02-30T12:00:00Z'` datetime начинает возвращать ok; CI зелёный; в хранилище/API уходит «дата», которую дальше нормализуют/интерпретируют как соседний день.
**Уверенность:** подтверждено (логика probe воспроизведена; `Date.parse` rollover подтверждён; suite 35 тестов без calendar cases; vitest зелёный)
**Severity:** низкая

### 2. Низкая — нет round-trip теста для `datetime`

**Суть:** спека FND-CORE-2 требует круговой инвариант минимум на money/integer/boolean/date; тесты покрывают ещё text/json, но **не** `datetime`. При этом `coerceFieldValue` для datetime нормализует в `toISOString()` (Z), а `formatFieldValue` возвращает входную строку as-is после валидации (в т.ч. с offset `+03:00`). Инвариант `format(coerce(x))` для offset-входов держится только потому, что coerce уже канонизировал — это не зафиксировано тестом format.
**Место:** `packages/core/tests/field-format.test.ts` секция `round-trip invariant` (~строки 360–470); асимметрия `packages/core/src/field-coerce.ts` `coerceDateTime` vs `field-format.ts` datetime branch
**Сценарий отказа:** изменение format (например, отказ offset-форм или лишняя нормализация) / изменение coerce ISO-формы не поймается format-suite; расхождение канона хранения datetime всплывёт позже на границе API/БД.
**Уверенность:** подтверждено (в suite нет datetime round-trip; поведение coerce vs format сверено по коду)
**Severity:** низкая

## Проверенные области — чисто

### Деньги / bigint

- `money`/`integer`: только `typeof value === 'bigint'` → `String(value)`; знак и precision > `Number.MAX_SAFE_INTEGER` покрыты тестами.
- На денежном/integer пути нет `parseFloat` / `toFixed` / деления / `Number(...)`.
- `Number(...)` в файле есть **только** для разбора year/month/day из regex на date/datetime (как в `field-coerce.ts`) — не на money path. Чисто относительно протокола аудита денег.

### SQL / RLS / tenant / секреты

- В code diff нет SQL, RLS, tenant-политик, секретов.
- Ошибки — только `{ field, reason }`; тесты явно проверяют отсутствие утечки payload в `JSON.stringify(error)` (unknown_type / invalid_type / date / datetime / json).

### XSS / reflection

- `text` / успешный `json` возвращают исходную строку as-is — по спеке (канон хранения, не HTML-escape). XSS только если ниже по стеку вставят без экранирования; в рамках format — чисто.
- Невалидный ввод в ошибках не отражается.

### Локали / хост

- Календарь через UTC (`setUTCFullYear` / `getUTC*`); datetime требует Z или `±HH:MM` — без зависимости от TZ/locale хоста.
- `localeCompare` / host locale formatting нет. UI i18n-ключей в diff нет.

### Вакуумные тесты / регрессии

- В `field-format.test.ts` нет `skip` / `it.fails` / `xit` / `todo` / пустых `catch`.
- 35 тестов зелёные (`vitest run packages/core/tests/field-format.test.ts`).
- Плотные проверки типов, money precision, secret non-leak, round-trip money/integer/boolean/date/text/json.
- Пробелы — см. находки #1–#2 (calendar + datetime round-trip), не «проглоченные» падения.
- Agents chore (inbox/done переносы, VALIDATION-REPORT) на рантайм не влияет.

### semgrep

- `--config=auto` по `packages/core/src/field-format.ts` — без находок.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-7fd6d21e` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-7fd6d21e.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) добавить в format-тесты `2024-02-30` / `2023-02-29` / `2024-04-31` для date и datetime; (2) round-trip кейс datetime: offset → coerce → format === `toISOString()` канон |
| Приоритет триажа | две низкие — одиночные coverage gaps; калибровка на усмотрение владельца |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |

Код приложения не менялся. PR не открывался.
