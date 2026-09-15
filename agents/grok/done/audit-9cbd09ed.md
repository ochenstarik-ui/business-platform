# Post-merge audit — grok — 9cbd09ed

- **Аналитик:** grok
- **Диапазон:** `84f040988d68118cde1d63a6ab19ec43f7b877d0..9cbd09ed8113c947035e855751cadea3e2c7f02c`
- **Короткий SHA:** `9cbd09ed`
- **Merge tip:** 9cbd09e — Merge PR #402 `chore(agents): раздать pair-3 задачу FND-API-39`; в диапазоне также влиты FND-API-38 (`negotiateLocale`), FND-DB-19 (`buildScopedUpsertQuery`), FND-CORE-19 (`undoExportSafetyPrefix` + rework trim заголовков), диспетч FND-API-39
- **Объём diff (apps/ + packages/):** `apps/api/src/accept-language.ts`, `apps/api/src/index.ts`, `apps/api/tests/locale-negotiation.test.ts`; `packages/core/src/data-import.ts`, `packages/core/tests/data-import.test.ts`; `packages/db/src/index.ts`, `packages/db/src/scoped-write.ts`, `packages/db/tests/scoped-write.test.ts`
- **Дата:** 2026-09-15 UTC (`2026-09-15T06:04:21Z`); Asia/Novosibirsk UTC+7 = 2026-09-15 13:04
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по трём код-фичам; чтение `write-query.buildUpsertQuery`, `data-export.stripExportSafetyPrefix` для контекста делегирования; сверка с постановками `agents/pair2/done/FND-DB-19-scoped-upsert.md`, `agents/pair3/done/FND-API-38-locale-negotiation.md`, `agents/pair/done/FND-CORE-19-undo-export-prefix.md` (intent, не чужие audit-отчёты); vitest/npm test в worktree не запускался

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Кратко, что изменилось

1. **FND-API-38** — `negotiateLocale(header, { supported, fallback })`: ранжирование Accept-Language (q → exact/subtag/wildcard → порядок в заголовке → порядок в supported), отказ `q=0`, канон написания из `supported`, Result/ValidationError.
2. **FND-DB-19** — `buildScopedUpsertQuery`: tenant первым в INSERT/`parameterOrder`, `conflictColumns` обязаны содержать `tenantColumn`, `updateColumns` не могут мутировать арендатора, делегирование в `buildUpsertQuery`.
3. **FND-CORE-19** — опция `undoExportSafetyPrefix` (default `false`) снимает один safety-apostrophe через `stripExportSafetyPrefix` на headers/cells; rework сохраняет безусловный `trim` заголовков как на `main`.
4. **FND-API-39** — только agents/docs (вне security-scope кода).

## Находки

### 1. Низкая — вакуум негативов upsert: OR-списки `reason`

**Суть:** в новых кейсах FND-DB-19 хелпер `assertValidationError` принимает `reason: string | string[]` и при массиве делает `expect(expected.reason).toContain(reason)`. Несколько негативов нового блока явно передают `['column_not_allowed', 'field_not_allowed']` вместо одного точного кода. Тест остаётся зелёным при любом из двух кодов / при смене поля ошибки на соседний делегированный reason из `buildUpsertQuery`.
**Место:** `packages/db/tests/scoped-write.test.ts` ~46–70 (хелпер); новые кейсы ~2075–2130 (`columns`/`conflictColumns`/`returning` not in allowedColumns).
**Сценарий отказа:** регрессия меняет точный `{field,reason}` (напр. `conflictColumns`/`column_not_allowed` ↔ `columns`/`field_not_allowed`) — гейт зелёный, вызывающий код по точному коду ломается незаметно.
**Уверенность:** подтверждено
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / количества
Проверил diff: денежных путей, `parseFloat`/`toFixed`/number-money в изменённых hunks нет. `Number()` в `parseQValue` (вес q∈[0,1]) и pre-existing coerce в `data-import` вне hunks FND-CORE-19 — не money. **Чисто.**

### Tenant isolation / RLS / scoped upsert
- `tenantColumn` обязателен, в `allowedColumns`, не дублируется в `columns`, immutable в `updateColumns`.
- **Сердце FND-DB-19:** `conflictColumns` без `tenantColumn` → `tenant_column_required` (тест + код).
- `parameterOrder[0] === tenantColumn`; SQL `INSERT … ("tenant_id", …)`.
- Идентификаторы через `quoteIdentifier` / `quoteQualifiedIdentifier` в `buildUpsertQuery`; значения — плейсхолдеры `$n`, не интерполяция.
- `DO UPDATE` без дополнительного `WHERE tenant = EXCLUDED.tenant`: при conflict-target, включающем арендатора, PG не сопоставит чужой ряд по этому `ON CONFLICT` (нужен unique на тех же колонках). Соответствует постановке FND-DB-19; defense-in-depth WHERE не требовался и у insert-scope тоже отсутствует. **Чисто относительно заявленного инварианта.**

### SQL injection / секреты
Секретов/credential в diff нет. Table/column quoting + placeholders. **Чисто.**

### XSS
`negotiateLocale` возвращает строку **из `supported`**, не сырой tag из заголовка — отражения клиентского Accept-Language в результате нет. Adversarial header-тесты (`<script>…`) только на «не бросает». `undoExportSafetyPrefix` восстанавливает `=`/`+`/`@` в **данных ячеек** (формульный CSV-риск при повторном экспорте без neutralize) — по дизайну, default `false`. Web-XSS из этого diff не следует. **Чисто.**

### Локали / timezone
Чистая функция, без `Intl`/host locale/TZ. UI ru/en key-пар в коде диапазона нет (только negotiation API). Написание результата — канон из `supported`. **Чисто.**

### FND-API-38 vs intent
Правила 1–8 постановки покрыты кодом и тестами (supported/fallback validation, case-insensitive + spelling, exact vs primary subtag, precedence q→matchType→headerIndex→supportedIndex, q=0 rejection + `*`, fallback на пустой/неподходящий header). Двойной разбор (`parseAcceptLanguage` затем свой цикл) — redundancy: `parseAcceptLanguage` сейчас почти всегда `ok` и отбрасывает q=0, а negotiate перечитывает header с q=0; на корректность правил не влияет. **Регрессий vs intent не видно.**

### FND-CORE-19 vs intent
Default `false`; single strip; trim/unquote до strip; headers trim безусловный (rework); round-trip и «`''=1` → `'=1` не `=1`» закреплены тестами. **Чисто.**

### Вакуумные тесты (кроме находки №1)
- locale-negotiation: точные `details`/`value`, без skip/`it.fails`; early `if (!ok) return` только после `expect(isOk)`.
- data-import FND-CORE-19: ассерты на headers/cells/values, без swallow.
- upsert: позитивы с точным SQL-string; throwing-getter кейс не доходит до getter `table` (отказ раньше по `tenantColumn`) — слабый тест, не маскирует дефект продукта. **Кроме №1 — чисто.**

## Итог

| Severity | Count |
|----------|-------|
| высокая / критическая | 0 |
| средняя | 0 |
| низкая | 1 (вакуум OR-reason в новых негативах upsert) |

Блокеров для панели нет. Код по трём фичам соответствует заявленным инвариантам; единственная подтверждённая находка — тестовый вакуум, не дыра изоляции/денег/инъекций.
