# Post-merge audit — grok — 903fea31

- **Аналитик:** grok
- **Диапазон:** `9931d5732689d78688cd42f1553cc6c8194be1e6..903fea31ad3a07fb723ff909fcbe58495ada5431`
- **Короткий SHA:** `903fea31`
- **Merge tip:** 903fea3 — Merge PR #375 `chore(agents): три задачи — проверка, включение хоста и запуск изоляции`; в диапазоне также #373 FND-CORE-18 (`fix(core): пропуск ведущего мусора по свойствам Unicode`) и #374 архив audit-9931d573
- **Объём diff (apps/ + packages/):** `packages/core/src/data-export.ts`, `packages/core/tests/data-export.test.ts`
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по FND-CORE-18; локальная симуляция `needsFormulaNeutralization` / `strip` на ZWSP/ideo/NNBSP/MMSP/ZWJ/SHY/NEL/OGHAM/VT/TAB; `vitest run packages/core/tests/data-export.test.ts` — **62/62 ok**

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

Нет подтверждённых и подозреваемых дефектов по чеклисту пост-мерж аудита в code-diff диапазона.

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях.
- `stringifyExportValue` для `bigint` по-прежнему `String(value)` без locale; diff не трогает этот путь.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL / RLS / tenant-scope / секреты / HTML/UI в diff нет.
- **CSV / spreadsheet formula injection (смежный XSS-класс экспорта):** FND-CORE-18 заменяет явный `LEADING_WHITESPACE` Set на `\p{White_Space}|\p{Cf}` при скане ведущего мусора перед `FORMULA_START` / apostrophe. Порядок «danger first, then skippable» сохранён — TAB/CR остаются стартерами несмотря на принадлежность к White_Space.
- Расширение закрывает дыры enum (ZWSP U+200B, ideographic U+3000, NNBSP U+202F, MMSP U+205F и прочие Cf) — ведущий невидимый мусор + `=` теперь нейтрализуется. Симуляция: ZWSP/ZWJ/SHY/NEL/OGHAM/`\v` + `=` → prefix `'`; alone-skippable → без prefix; `a=1` → без prefix; roundtrip `strip ∘ neutralize` на этих кейсах — ok.
- Итерация `for…of` вместо индексного `value[i]` корректно идёт по code points (улучшение для astral; White_Space/Cf в практике BMP).
- Regex `/^[\p{White_Space}\p{Cf}]$/u` без флага `g` — `lastIndex` не чередует false-негативы.

### Локали / хост

- Свойства Unicode через `\p{…}` с флагом `u` — не зависят от `LC_*` / `Intl` хоста (в отличие от `\s` / `localeCompare`). UI-строк / locale keys diff не добавляет.
- Info (не дефект): набор White_Space|Cf следует таблице Unicode движка V8/Node; поведение может чуть расширяться на новых codepoints при апгрейде runtime — это заявленная цель FND-CORE-18 вместо ручного enum.

### Регрессии и вакуум

- Новые тесты FND-CORE-18: точные `toBe` / roundtrip / регрессия FND-CORE-16/17; без `skip` / `it.fails` / `todo` / `xit` / `.only` / OR-списков исходов.
- Локальный прогон: **62 passed**.
- Agents-часть диапазона (inbox FND-API-31/32, FND-CFG-10, done FND-CORE-18, архив audit-9931d573, VALIDATION-REPORT) — задания/отчёты, не production-код аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-903fea31` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-903fea31.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | нет |
| Prior | FND-CORE-18 закрывает пробелы явного whitespace-enum из FND-CORE-16/17 — **улучшение** относительно pre-merge |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
