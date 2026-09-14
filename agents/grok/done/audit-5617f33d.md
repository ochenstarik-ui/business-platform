# Post-merge audit — grok — 5617f33d

- **Аналитик:** grok
- **Диапазон:** `79a8e15d6a9abe2999e015d5db284ee6a76984ff..5617f33d8a6a982599639f270fd6a41d182dec96`
- **Короткий SHA:** `5617f33d`
- **Merge tip:** 5617f33 — fix(core): считать колонки в конце строки (FND-CORE-13) (#340); в диапазоне также chore agents FND-DB-16 / FND-API-24 / FND-API-25 (#339) и архив аудита 1a6733c4 (#338)
- **Объём diff:** `packages/core/src/data-import.ts` + `packages/core/tests/data-import.test.ts`; docs/agents (skim); `VALIDATION-REPORT.md` (счётчик md)
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по `packages/**`; статический разбор тестов на skip/fails/todo; локальный `vitest run packages/core/tests/data-import.test.ts` на tip `5617f33d` — **26/26 passed**

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

Критических / высоких / средних / низких дефектов в code-diff **не найдено**.

## Проверенные области — чисто / закрыто

### FND-CORE-13 — предел колонок (основной код-мерж)

- **Было:** `too_many_columns` срабатывал только на разделителе → последняя ячейка (закрытая `\n` / EOF) не входила в счёт → при `maxColumns=100` строка из 101 колонки принималась без ошибки (отказ с 102).
- **Стало:** инкремент на разделителе без проверки; сверка `cellCountInRow > maxColumns` **один раз** в конце строки (ветка newline) и в EOF-flush после push последней ячейки. Ровно `maxColumns` принимается; `maxColumns+1` и `+2` дают **ровно одну** запись `too_many_columns` на строку; `column` = фактическое число колонок.
- Trailing delimiter (`a,b,` → 3 ячейки) и последняя строка без `\n` покрыты тестами и совпадают с контрактом.
- Старый вакуумный fallback («если 101 чисто — проверь 102») убран; ожидания жёсткие по `code` / `row` / `column`.

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat` / `toFixed` / `number` на money/qty путях. Меняется только учёт колонок CSV-парсера.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL, tenant/RLS, auth, HTML/XSS-поверхностей в diff нет. Секретов в diff нет. CSV formula injection / ReDoS этим патчем не затрагиваются (лимит колонок ужесточается до контракта, не ослабляется).

### Локали / хост

- UI-строк / i18n / `localeCompare` / TZ хоста в code diff нет. Сообщения ошибок — прежние английские литералы.

### Регрессии и вакуум

- В `data-import.test.ts` **нет** `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only`.
- Новые кейсы: boundary 100/101, +2 → одна ошибка, custom `maxColumns`, trailing delimiter, EOF без newline — мутационно-чувствительны к возврату проверки на delimiter.
- Локальный прогон: `vitest run packages/core/tests/data-import.test.ts` → 26 passed на tip.

### Docs / agents (не runtime)

- #338 архив аудита `1a6733c4`, #339 inbox-задачи FND-API-24/25 и FND-DB-16 REVIEW-FINDING, пересчёт счётчика md в `VALIDATION-REPORT.md` — вне runtime-поверхности; код приложения не меняют.

### Зафиксировано спекой (не дефект)

- `too_many_columns` остаётся soft `parseErrors` при `ok` результате парсера, строка всё равно попадает в `rawRows` — поведение до патча, задача его не меняла.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-5617f33d` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-5617f33d.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | нет по этому диапазону |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 0          |

Код приложения не менялся. PR не открывался.
