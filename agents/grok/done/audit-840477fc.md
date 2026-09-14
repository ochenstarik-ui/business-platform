# Post-merge audit — grok — 840477fc

- **Аналитик:** grok
- **Диапазон:** `55d0841b26217854857414f2fa883f8490507080..840477fc14fa93c3b6f9e77534e6290fb385c6e0`
- **Короткий SHA:** `840477fc`
- **Merge tip:** 840477f — Merge PR #365 `feat(db): курсор только по непустым колонкам (FND-DB-17)`; в диапазоне также #364 (dispatch pair2/pair3) и архив audit-55d0841b
- **Объём diff (apps/ + packages/):** `packages/db/src/scoped-select.ts`, `packages/db/tests/scoped-count.test.ts`, `packages/db/tests/scoped-select.test.ts`
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по FND-DB-17 + AMEND whereEquals; чтение `scoped-select.ts` / `keyset-where.ts` / `buildScopedWhere`; статический поиск callers `buildScopedSelectQuery` / `after: true` вне тестов; проверка вакуума (`skip` / `it.fails` / `.only`) в изменённых тестах. Чужие audit-отчёты (`agy-analitiks` / `codex`) до выводов не читались. Prior grok audits — только как образец формата. Локальный vitest в этом тике не гонялся.

## Находки

### 1. Низкая — Method A остаётся trust-декларацией без сверки со схемой БД

**Суть:** `nonNullColumns` — заявление вызывающего, что колонки курсора NOT NULL. Реализация Способа А корректно **отклоняет** cursor без полного покрытия `orderBy` ⊆ `nonNullColumns` (`column_nullable`) и валидирует тип/membership в `allowedColumns`. Но при **ложной** декларации (nullable-колонка внесена в список) SQL keyset всё равно строится: одиночный `"col" > $n` / кортеж `(a,b) > ($n,$n+1)`. В PostgreSQL сравнение с `NULL` даёт UNKNOWN → строки с NULL в ключе курсора выпадают из страницы (пропуски/дыры пагинации), без ошибки на уровне билдера.
**Место:** `packages/db/src/scoped-select.ts:411–416` (проверка множества), `:421–446` (сборка keyset/tuple); контракт JSDoc `:50–58`. Схема/`information_schema` / runtime IS NOT NULL в diff не появляются — это и есть Способ А.
**Сценарий отказа:** будущий caller указывает `nonNullColumns: ['created_at','id']`, хотя `created_at` nullable; часть строк с `created_at IS NULL` никогда не попадает в keyset-страницы.
**Уверенность:** подозрение (контракт и SQL-поведение подтверждены чтением кода; живой прогон с nullable данными не делался)
**Severity:** низкая (by design Способа А; в этом SHA app-callers `buildScopedSelectQuery` / `after: true` вне тестов нет — регресс продакшена не материализуется)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `toFixed` / `Number(...)` на money-путях. `limit` по-прежнему через `Number.isSafeInteger` для пагинации — не money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Tenant scope и soft-delete остаются в `buildScopedWhere` (`tenant_id = $1`, `deleted_at IS NULL` unless `includeDeleted`); `buildScopedSelectQuery` после рефакторинга вызывает `buildScopedWhere(spec)` один раз и при `after: true` дописывает `AND <cursorClause>` + расширяет `parameterOrder` — tenant-префикс не снимается.
- Идентификаторы по-прежнему через `quoteIdentifier` / `quoteQualifiedIdentifier`; whereEquals/orderBy колонки ограничены `allowedColumns`.
- AMEND whereEquals: ошибки `buildWhereEquals` с `field: 'where'` мапятся в `{ field: 'whereEquals', reason: … }` (`field_not_allowed` → `column_not_allowed`); тесты select↔count на идентичность формы отказа добавлены.
- Секретов/credentials в diff нет. HTML/XSS-поверхностей нет (чистый SQL-builder в `packages/db`).
- Живых callers `buildScopedSelectQuery(` вне `packages/db` (исключая тесты) нет — ломающее требование `nonNullColumns` пока не бьёт apps/.

### Локали / хост

- Направлений сортировки: `toUpperCase()` только для ASC/DESC; нет `localeCompare` / `Intl` / TZ-зависимого форматирования в hunks. UI-строк / пар локалей ru/en в code diff нет.

### Регрессии и вакуум

- Способ А: `after: true` без полного `nonNullColumns` → `{ field: 'orderBy', reason: 'column_nullable' }`; пустой массив / частичное покрытие / mid-key gap — покрыты новыми тестами; положительные кейсы сверяют полный SQL и `parameterOrder`.
- Старые FND-DB-14/15/16 cursor-тесты: по AMEND-2 дополнено ровно `nonNullColumns` списками из `orderBy` (утверждения SQL/плейсхолдеров не ослаблялись по отчёту pair2; в diff — добавление поля + новые describe-блоки FND-DB-17 / whereEquals shape).
- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Рефакторинг: убрано двойное построение where (select больше не звал whereEquals отдельно поверх `buildScopedWhere`); `placeholderStart = baseWhere.parameterOrder.length + 1` согласован с тестами (`$2` после tenant, `$3+` после whereEquals).
- `buildKeysetWhere` по-прежнему отдаёт clause без ведущего `AND` (`"id" > $n`) — склейка `WHERE … AND ${cursorClause}` корректна.

### Docs / inbox в диапазоне (вторично)

- Перенос FND-DB-17 (+ AMEND / AMEND-2) в `agents/pair2/done/`, inbox `FND-CORE-17` (grok) и `FND-API-29` (pair3), архив `audit-55d0841b` — задания/мета, не предмет code-audit.

## Передача ревьюеру (handoff)

1. Находка 1 — residual Способа А: при появлении первых app-callers требовать, чтобы `nonNullColumns` отражали реальные NOT NULL (миграции/схема), либо явно принять trust-model в гайде db-пакета.
2. FND-DB-17 + whereEquals error-shape AMEND — с точки зрения этого SHA замечаний по безопасности tenant/SQL и вакууму тестов нет; можно считать закрытыми после сбора панели.
3. Новые inbox-задания (#364: FND-CORE-17 / FND-API-29) к коду этого диапазона не относятся — триаж после отчётов панели.
