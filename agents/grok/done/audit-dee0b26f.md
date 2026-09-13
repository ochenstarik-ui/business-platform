# Post-merge audit — grok — dee0b26f

- **Аналитик:** grok
- **Диапазон:** `c542111e46203a4e073836d38798c724c7429b4e..dee0b26f6d9bf22f2c9c7c09645bddba9be1c61e`
- **Короткий SHA:** `dee0b26f`
- **Merge tip:** dee0b26f — feat(api): createModuleHost (FND-API-6) (#227) + feat(core): coerceFieldValue (FND-CORE-1) (#225) + chore dispatch (#226)
- **Объём diff:** `apps/api/src/module-host.ts` + тесты; `packages/core/src/field-coerce.ts` + export + тесты; agents chore / VALIDATION-REPORT
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; runtime-пробы `Date.parse` / regex datetime; статический разбор тестов (npm test не перезапускался)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — `coerceDateTime` принимает несуществующие календарные даты и молча сдвигает их

**Суть:** для типа `date` календарь проверяется через `Date.UTC` + сверку year/month/day (отклоняет `2024-02-30`). Для `datetime` проверка только regex + `Date.parse` + `toISOString()`. В JS `Date.parse('2026-02-30T12:00:00Z')` и `Date.parse('2023-02-29T12:00:00Z')` дают валидный ms с **ролловером** дня → наружу уходит другая дата без ошибки.
**Место:** `packages/core/src/field-coerce.ts` `coerceDateTime` ~74–82; контраст с `coerceDate` ~55–71. Тесты: `packages/core/tests/field-coerce.test.ts` datetime — нет кейсов invalid calendar (в отличие от date `2024-02-30`).
**Сценарий отказа:** Entity Engine поле datetime получает `2026-02-30T12:00:00Z` → `ok('2026-03-02T12:00:00.000Z')`; то же для невисокосного `2023-02-29…` → `2023-03-01…`. Данные портятся молча; UI/отчёты показывают «исправленную» дату.
**Уверенность:** подтверждено (runtime-проба `Date.parse` + чтение кода; month 13 / day 32 / hour 25 regex пропускает, но `Date.parse` даёт NaN и корректно отклоняется — дыра именно в rollover-кейсах вроде 02-30 / 02-29 non-leap)
**Severity:** средняя

### 2. Низкая — тесты datetime не покрывают invalid calendar (вакуум относительно date)

**Суть:** suite `date` явно отвергает `2024-02-30`; suite `datetime` проверяет только format garbage (`2026-09-05`, space-separated, not-a-date). Регрессия из находки 1 не ловится CI.
**Место:** `packages/core/tests/field-coerce.test.ts` describe `datetime` ~92–110
**Сценарий отказа:** правки `coerceDateTime` могут оставить rollover; зелёный pipeline не сигналит.
**Уверенность:** подтверждено (статический разбор тестов)
**Severity:** низкая (следствие / усилитель находки 1; исправляется теми же кейсами)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- `money` и `integer`: только `BigInt(raw)` после `^[+-]?\d+$`; нет `parseFloat` / `toFixed` / IEEE-арифметики по суммам.
- Покрыт oversized minor (`9007199254740993n`); дроби / scientific отклоняются (`1.5`, `1e3`, `12.00`).
- `Number(...)` в файле только для year/month/day из digit-групп date — не денежный путь.

### createModuleHost (FND-API-6)

- Сборка: validateBlockManifest → resolveModuleLoadOrder → buildModuleMountTable → buildModulePermissionRegistry → frozen host; ошибки нижних слоёв пробрасываются as-is.
- `hasOwn` при копировании `apiPrefix` / `enabled`; default `enabled: true` согласован с mount-table.
- `handle`: не бросает на битом pathname/granted; permission miss → 404 (через существующий `toModuleHttpResponse`) — без утечки существования маршрута.
- Reflection: ValidationError details без отражения входного payload (тест с `<script>` / nested secret).
- Дубликаты id ловятся на `resolveModuleLoadOrder` / mount / registry (не регресс этого diff).

### Изоляция / SQL / RLS / секреты / XSS / локали

- В code diff нет SQL, RLS/tenant, секретов, HTML-рендера.
- Datetime требует абсолютный instant с `Z` / `±HH:MM` — без зависимости от пояса хоста на входе; date нормализуется через UTC.
- Boolean vocabulary через ASCII `toLowerCase` sets — без locale-зависимых правил.

### Регрессии и вакуум (кроме находки 2)

- В `module-host.test.ts` / `field-coerce.test.ts` нет `skip` / `it.fails` / `todo` / `xit`.
- module-host тесты содержательные: non-array, invalid manifests, cycle/missing dep, duplicate prefix, enabled false → 503, permission gate, freeze, no-throw.
- Agents chore / VALIDATION-REPORT — вне security/correctness поверхности кода.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-dee0b26f` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-dee0b26f.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) в `coerceDateTime` после regex разобрать Y-M-D и сверить календарь так же, как `coerceDate` (или парсить компоненты и отклонять rollover до `toISOString`); (2) добавить тесты `2026-02-30T12:00:00Z` / `2023-02-29T12:00:00Z` → `invalid_datetime` |
| Prior | n/a для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
