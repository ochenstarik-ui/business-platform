# Post-merge audit — grok — 90ff89f5

- **Аналитик:** grok
- **Диапазон:** `e5b5fa895d4982cc45681c8ebdf67836198d0850..90ff89f54e5bb8cf94dde6830aa89a558b459efc`
- **Короткий SHA:** `90ff89f5`
- **Merge tip:** 90ff89f — test(core): FND-CORE-15 export roundtrip (#349); в диапазоне также FND-API-25 / AMEND (#347), FND-DB-16 (#344), FND-CORE-14 (#343), плюс chore/docs agents (#345–#348)
- **Объём code-diff:** `apps/api/src/{paging-unwrap,history,companies,contacts,dashboard,orders}.ts` + тесты; `packages/db/src/{scoped-count,scoped-select,count-query,index}.ts` + `scoped-count.test.ts`; `packages/core/tests/{validation,data-export}.test.ts`
- **Дата:** 2026-09-15 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по `apps/**` / `packages/**`; статический разбор skip/fails/todo; локальный vitest на tip `90ff89f5` — **183/183 passed** (`paging-unwrap`, `history`, `scoped-count`, `validation`, `data-export`)

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Select vs count: разные `field` у ошибок `whereEquals` — низкая / подтверждено

- **Суть:** `buildScopedCountQuery` валидирует через `buildScopedWhere`, который мапит ошибки `buildWhereEquals` в `{ field: 'whereEquals', reason: 'column_not_allowed'|… }`. `buildScopedSelectQuery` по-прежнему делает **ранний** вызов `buildWhereEquals` и при отказе возвращает исходный `{ field: 'where', reason: 'field_not_allowed'|… }` **до** `buildScopedWhere`. SQL WHERE для валидного спека совпадает; контракт ValidationError для «колонка не в allowlist» / дубликатов **расходится** между select и count.
- **Где:** `packages/db/src/scoped-select.ts` (ранний блок `whereEquals` ~стр. 362–371) vs `buildScopedWhere` (~стр. 178–186) / `packages/db/src/scoped-count.ts`
- **Сценарий:** клиент `buildScopedSelectQuery` с `whereEquals: ['not_allowed']` получает `field: 'where'`; тот же спек в `buildScopedCountQuery` — `field: 'whereEquals'`. Автотесты count зафиксировали новый контракт; select сохранил старый путь.
- **Уверенность:** подтверждено
- **Severity:** низкая (внутренняя API-форма ошибок; изоляция/SQL не ослаблены)

Критических / высоких / средних дефектов в code-diff **не найдено**.

## Проверенные области — чисто / закрыто

### FND-API-25 — общий `decodeCursor` + History peek ULID

- Централизованный `decodeCursor` / `unwrapDecodedCursor` / алиас `decodePagingCursor` в `apps/api/src/paging-unwrap.ts`: `undefined` → `undefined`; иначе `unwrapPagingResult(coreDecodeCursor)`.
- Для `ValidationError` из core (forged/invalid) по-прежнему **rethrows** тот же `ValidationError` (как старые private-методы `throw decoded.error` и dashboard `unwrap`). Не-ValidationError → generic `Error('paging_failed')` без утечки internals — покрыто тестами.
- Побочный эффект централизации: services (companies/contacts/orders/history/dashboard) теперь пишут `console.error` JSON `paging_failed` + field/reason на отказ курсора (раньше private decode без лога). Секреты/подпись в лог не попадают — только коды валидации.
- **History peek (AMEND):** `assertUlid` только на `pageRows`, не на over-fetch peek. Peek используется лишь для `hasMore`; в `createDomainEvent` / `nextCursor` не уходит. Корректно и убирает ложный отказ на мусорном peek id.
- Tenant scope в history: `tenant_id = $1` + target filters; cursor anchor тоже tenant-scoped. Без изменений изоляции в худшую сторону.

### FND-DB-16 — count из той же спеки, что select

- `buildScopedTable` + `buildScopedWhere` вынесены; `buildScopedCountQuery` собирает `SELECT COUNT(*) FROM <quoted> <same WHERE>` без presentation (`columns`/`orderBy`/`limit`/`offset`).
- `after: true` → `{ field: 'after', reason: 'not_supported' }` (count с курсором запрещён); `after: false`/absent ок.
- Идентификаторы таблицы/колонок через `quoteQualifiedIdentifier` / `quoteIdentifier` + allowlist — SQL injection по динамическим именам не открыта.
- Tenant обязателен в allowlist; soft-delete `IS NULL` по умолчанию; `whereEquals` не может дублировать tenant/deletedAt.
- Старый `buildCountQuery` помечен `@deprecated` — не удалён (ожидаемо).
- Находка #1 — единственный разрыв контракта ошибок; семантика WHERE для валидных спек совпадает (тесты parameterOrder / clause match).

### FND-CORE-14 / FND-CORE-15 — тесты core

- Только тестовые усиления: forbidden keys на любой глубине; export roundtrip contract. Runtime `packages/core/src` в этом диапазоне **не менялся**.

### Деньги / bigint

- В code-diff нет новой денежной арифметики / `parseFloat` / `toFixed` на money path. Dashboard money helpers не затронуты патчем курсора. `Number(raw)` в history — прежний парсер limit query-string, не money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Tenant остаётся обязательным параметром scoped WHERE; history/list SQL с `$1 = tenant_id`.
- Секретов продукта в diff нет (только тестовые fixture-строки secret ≥32 chars в api tests — не коммитить как прод-секреты, это тестовые константы).
- XSS / HTML поверхностей в diff нет.

### Локали / хост

- UI i18n / парные ru/en ключи в code-diff не менялись. `localeCompare` в сортировке history fields — прежнее поведение, не регрессия этого диапазона.

### Регрессии и вакуум

- В затронутых тестах **нет** `skip` / `it.fails` / `todo` / `xit` / `.only` (совпадение «skips» в data-export — описание контракта first-char, не `it.skip`).
- Новые кейсы: forged/wrong-key/corrupt cursor до открытия БД; peek ULID; select↔count clause/parameterOrder parity; after not_supported; forbidden-key depth; export roundtrip — мутационно-чувствительны.
- Vitest tip `90ff89f5`: **183 passed / 0 failed** (5 файлов выше).

### Docs / agents (не runtime)

- Inbox/done задач, архив аудита 5617f33d, VALIDATION-REPORT счётчик — вне runtime; код приложения не ослабляют.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-90ff89f5` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-90ff89f5.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | по желанию: убрать ранний `buildWhereEquals` в `buildScopedSelectQuery` (или мапить ошибки так же, как `buildScopedWhere`), чтобы select/count отдавали один `field`/`reason` |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
