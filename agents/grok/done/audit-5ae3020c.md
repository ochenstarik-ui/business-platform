# Post-merge audit — grok — 5ae3020c

- **Аналитик:** grok
- **Диапазон:** `8c87f7013fd339a6670c748af1c28d0919965e52..5ae3020cdeccee0df176868b9481d9676f707697`
- **Короткий SHA:** `5ae3020c`
- **Merge tip:** 5ae3020c — chore(agents): развернуть пары+grok+codex на фундамент (#200); код-мержи PILOT-7 / CFG-16 / API-17 / DB-8 (#196–#199)
- **Объём diff (код):** `apps/api/src/cookies.ts` + tests; `packages/config/src/set-path.ts` + exports + tests; `packages/core/src/result-collect.ts` + export + tests; `packages/db/src/where-equals.ts` + export + tests; agents inbox/done + VALIDATION-REPORT count
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор `git diff` по code path; static scan тестов на skip/fails/only; semgrep `--config=auto` по четырём новым исходникам — без находок; npm test не перезапускался

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `parseCookies`: любой exception → `ok({})`

**Суть:** внешний `try/catch` в `parseCookies` при любой неожиданной ошибке возвращает `ok({})`, а не `err(...)`. Пустой jar неотличим от «cookies не было» / whitespace-only. Для lenient parser по API-17 это согласовано с «never throws», но потребитель auth/session может принять silent empty как «не залогинен» вместо сигнала о сбое парсера.
**Место:** `apps/api/src/cookies.ts:20-76` (catch ~74–76)
**Сценарий отказа:** если когда-либо `Object.defineProperty` / внутренности Result начнут бросать на экзотическом ключе/окружении, middleware сессии увидит пустой map и продолжит как anonymous вместо явной ValidationError/500.
**Уверенность:** подозрение (сейчас catch практически недостижим на штатном пути; контракт API-17 требует Result без throw)
**Severity:** низкая

## Проверенные области — чисто

### Деньги / bigint

- Денежного пути в diff нет. `buildWhereEquals` использует `BigInt` только для проверки overflow `startIndex + columns.length` vs `Number.MAX_SAFE_INTEGER` — не для сумм.
- `collectResults` / `partitionResults` сохраняют `bigint` в значениях (покрытие в тестах). `parseFloat` / `toFixed` / IEEE-арифметика по деньгам в code diff отсутствуют.

### SQL / tenant / RLS

- `buildWhereEquals`: allowlist + `quoteIdentifier` + `$n` плейсхолдеры; ошибки без отражения пользовательского ввода (`field_not_allowed` / `duplicate_column` / `empty_allowed` / `invalid_start`). Инъекции через имя колонки в allowed закрыты кавычками (в т.ч. `"` / `;` в тестах).
- Пустой `columns` → `ok('')` — по спецификации DB-8; tenant/`tenant_id` не зашит в хелпер (ответственность вызывающего allowlist + обязательные колонки). RLS/HTTP-слоя в diff нет.

### Прототип / секреты / XSS

- `parseCookies`: ключи через `Object.defineProperty` + first-wins; тесты `__proto__` / `constructor` / `toString`.
- `setConfigPath`: блок сегментов `__proto__` / `constructor` / `prototype`, иммутабельный clone вдоль пути, structural sharing; экспорт в browser entry рядом с `get-path` — без UI/XSS поверхности в этом diff.
- Секретов, credential-литералов, HTML/innerHTML/ReDoS в code diff нет.

### Локали

- Пользовательских UI-строк и ключей ru/en в code diff нет; machine `reason` в ValidationError.

### Регрессии и вакуум

- В четырёх новых test-файлах (~1709 строк) нет `skip` / `it.fails` / `xit` / `.only` / `describe.skip` (статический разбор).
- Покрытие требований API-17 / CFG-16 / PILOT-7 / DB-8 выглядит плотным (proto, injection, overflow startIndex, short-circuit collectResults).

### Agents / chore

- Переносы inbox→done и новые FND-* задания; VALIDATION-REPORT: счётчик markdown 316→322. Код приложения этими файлами не меняется.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-5ae3020c` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-5ae3020c.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (опционально) в `parseCookies` на catch возвращать `err(ValidationError)` с нейтральным reason вместо `ok({})`, если парсер начнут звать на критичном auth-пути |
| Prior | n/a для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 1          |

Код приложения не менялся. PR не открывался.
