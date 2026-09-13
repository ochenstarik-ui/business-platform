# Post-merge audit — grok — 37cf5c4b

- **Аналитик:** grok
- **Диапазон:** `2dd8d7be161eb26ffa02891dbf42a9f2668949f1..37cf5c4b00c60b76add4e74405b18633abfc0b7b`
- **Короткий SHA:** `37cf5c4b`
- **Merge tip:** 37cf5c4b — Merge pull request 'feat(db): buildSelectQuery (FND-DB-1)' (#202) from pair4/select-query into main
- **Объём diff (код):** `packages/db/src/select-query.ts` (new), export в `packages/db/src/index.ts`, `packages/db/tests/select-query.test.ts` (~601 строк); agents pair4 inbox→done chore
- **Дата:** 2026-09-12 (UTC+7)
- **Инструменты:** ручной разбор `git diff` по code path; сверка с хелперами `limit-offset` / `where-equals` / `quote-qualified`; static scan тестов на skip/fails/only; semgrep по файлу — недоступен в этом прогоне (invalid scanning root / path); npm test не перезапускался

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `offset` без `limit` даёт `invalid_limit`, а не явный контракт

**Суть:** при `spec.offset !== undefined` и `spec.limit === undefined` код всё равно зовёт `buildLimitOffsetClause(spec.limit as number, offset)`. `undefined` не проходит `typeof limit === 'number'` в `buildLimitOffsetClause` → `err({ field: 'limit', reason: 'invalid_limit' })`. Каст `as number` скрывает дыру от typecheck. Спека FND-DB-1 говорит «limit/offset … не заданы — без клаузы», но не фиксирует поведение «только offset»; тестов на offset-only нет. Вызывающий получает misleading reason (`limit` вместо `offset`/отдельного reason) и не может получить чистый `OFFSET n` без LIMIT.
**Место:** `packages/db/src/select-query.ts:78-84`; делегат `packages/db/src/limit-offset.ts:25-27`
**Сценарий отказа:** API/репозиторий передаёт `{ offset: 20 }` без limit (пагинация «skip N» / cursor-style); клиент видит ValidationError на `limit`, хотя offset валиден. Либо будущий рефактор «разрешить OFFSET без LIMIT» молча ломается о каст.
**Уверенность:** подтверждено (ветка `limit !== undefined || offset !== undefined` + typeof-check в хелпере; в тестах есть только limit-without-offset, не наоборот)
**Severity:** низкая

## Проверенные области — чисто

### Деньги / bigint

- Денежного пути в diff нет. Имена колонок вроде `price_cents` встречаются только в тестах как идентификаторы — билдер не парсит и не арифметит суммы.
- `parseFloat` / `toFixed` / IEEE-арифметика по деньгам в code diff отсутствуют.

### SQL / tenant / RLS / секреты

- Идентификаторы: `quoteQualifiedIdentifier` + `quoteIdentifier`; значения WHERE только через `$n` из `buildWhereEquals` (startIndex=1). Allowlist на SELECT/WHERE/ORDER BY.
- Инъекции через table/column (в т.ч. `"; DROP…`, embedded `"`) закрыты кавычками; тесты Requirement 7 это фиксируют.
- Ошибки без отражения пользовательских строк в `reason`/`field` (тест на secretPayload).
- Tenant/`tenant_id` / RLS не зашиты в билдер — как у соседних DB-хелперов; ответственность вызывающего (allowlist + обязательные where-колонки). HTTP/RLS-слоя в diff нет.
- Секретов / credential-литералов в code diff нет.

### XSS / локали

- UI/HTML/innerHTML/ReDoS поверхностей нет; пользовательских ru/en строк нет — только machine `reason` в ValidationError.

### Регрессии и вакуум

- В `select-query.test.ts` нет `skip` / `it.fails` / `xit` / `.only` / `describe.skip` (статический разбор).
- Покрытие плотное: quoting, allowlist, duplicates, where/order/limit assembly, injection, no-throw, immutability frozen spec.
- Пробел: нет кейса «offset задан, limit нет» (см. находку 1). Также нет явной передачи `maxLimit` через `SelectQuerySpec` — unbounded LIMIT остаётся на совести вызывающего (как у `buildLimitOffsetClause` без opts).

### Agents / chore

- Перенос FND-DB-1 inbox→done; на runtime не влияет.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-37cf5c4b` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-37cf5c4b.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) явно задокументировать и протестировать: offset без limit → либо отдельный `err` с field/reason про пару limit/offset, либо требовать limit; убрать `as number`; (2) опционально прокинуть `maxLimit` в `SelectQuerySpec`, если Entity Engine должен резать страницы на этом слое |
| Prior | n/a для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
