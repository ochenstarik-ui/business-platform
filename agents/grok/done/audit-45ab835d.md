# Post-merge audit — grok — 45ab835d

- **Аналитик:** grok
- **Диапазон:** `69e508105e6f5762252ceba9594d04345011a883..45ab835d7343317c72d7654e26912b71e7b455b1`
- **Короткий SHA:** `45ab835d`
- **Merge tip:** 45ab835 — Merge PR #278 chore(agents); в диапазоне также #277 `feat(db): buildCountQuery (FND-DB-6)`, #276 `feat(core): buildEntitySchema (FND-CORE-1)`
- **Объём diff (код):** `packages/core/src/entity-schema.ts` (+133), `packages/core/tests/entity-schema.test.ts` (+790), `packages/db/src/count-query.ts` (+74), `packages/db/tests/count-query.test.ts` (+654), экспорты в `packages/core|db/src/index.ts`. Agents: inbox/done FND-*, архив отчётов `audit-69e50810`, замечание FND-API-14.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; сверка с `buildWhereEquals` / `quoteQualifiedIdentifier` / `validateFieldDefinition` / `buildSelectQuery`; semgrep OSS (`--config=auto`) по новым исходникам — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — вакуум в проверке точного `{field, reason}` для FND-DB-6 п.4

**Суть:** тесты на отказ `whereEquals` (колонка вне allowlist, регистр, дубликаты) принимают *наборы* допустимых `field` и `reason` через `toContain`, а не жёсткий контракт спеки `{field:'whereEquals', reason:'column_not_allowed'|'duplicate_column'}`. Реализация сейчас отдаёт нужные коды (свой pre-check до `buildWhereEquals`), но регрессия к делегированию «как есть» в `buildWhereEquals` (`field:'where'`, `reason:'field_not_allowed'`) эти тесты **не поймают**.
**Место:** `packages/db/tests/count-query.test.ts` ~435–490 (`assertValidationError` с `field: ['whereEquals', 'where', ...]` и `reason: ['column_not_allowed', 'field_not_allowed']`).
**Сценарий отказа:**
1. Удаляют pre-check в `buildCountQuery`, оставляют только `buildWhereEquals(...)`.
2. `whereEquals: ['secret']` при `allowedColumns: ['id']` → `err` с `field:'where'`, `reason:'field_not_allowed'`.
3. Тесты §Requirement 4 остаются зелёными; контракт FND-DB-6 п.4 и единообразие с вызывающим кодом, ожидающим `whereEquals`/`column_not_allowed`, ломается незаметно.
**Уверенность:** подтверждено (чтение тестов + сравнение с текущим `count-query.ts` ~49–58)
**Severity:** низкая (качество гейта, не дыра в SQL)

### 2. Низкая (подозрение) — чтение полей `unknown`-spec без `hasOwn`

**Суть:** `buildCountQuery` принимает `unknown` и читает `s.table` / `s.allowedColumns` / `s.whereEquals` обычным доступом к свойствам. При загрязнённом `Object.prototype` пустой `{}` может получить унаследованные `table` и `allowedColumns` и собрать `SELECT COUNT(*) ...` без собственных полей входа. Спека FND-DB-6 этого не требует (в отличие от FND-CORE-1 п.10), тест есть только на `Object.create(null)`, не на polluted prototype.
**Место:** `packages/db/src/count-query.ts` ~20–39
**Сценарий отказа:** в том же процессе уже отравлен `Object.prototype.table` / `.allowedColumns` → вызов `buildCountQuery({})` проходит валидацию типа и строит COUNT по унаследованным значениям (экранирование идентификаторов всё же сработает). Для эксплуатации нужна предварительная pollution — поэтому не выше низкой.
**Уверенность:** подозрение (паттерн воспроизводится на доступе к свойствам; в рантайме пакета не гонялось)
**Severity:** низкая (defense-in-depth на границе `unknown`)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В `buildCountQuery` нет `Number` / `parseFloat` / `toFixed` (соответствует FND-DB-6 п.10); строится только SQL-строка, значений счётчика нет.
- `buildEntitySchema` не трогает денежные величины: тип `money` проходит через существующий `validateFieldDefinition` / `coerceFieldValue` для `defaultValue` (вне этого diff). Нового денежного `number`-пути нет.

### SQL / инъекции / RLS / tenant

- Таблица — только через `quoteQualifiedIdentifier`; фильтры — `buildWhereEquals` + `$n` плейсхолдеры; allowlist + дубликаты проверяются до сборки WHERE.
- Инъекционные имена таблицы/колонок в тестах (§Security) экранируются кавычками PG.
- Билдер **не** навязывает `tenant_id` в WHERE: при пустом/отсутствующем `whereEquals` получается COUNT по всей таблице — так и задумано в FND-DB-6 п.5; изоляция остаётся на RLS + вызывающем (как у `buildSelectQuery`). Новой обходной дыры относительно выборки нет.
- Секретов в code-diff нет.

### XSS / UI / локали

- UI/строк локалей в diff нет.
- Сортировка кастомных ключей в схеме — строго `<`/`>` без `localeCompare` (тест ~520); хост-локаль/TZ не используются.

### FND-CORE-1 — соответствие спеке

- Валидация `entity`, массивов, пустого `systemFields`, делегирование в `validateFieldDefinition`, `shadows_system_field`, дубликаты, порядок system→sorted custom, `system` flag, deep freeze, Result-без-throw, ошибки только `{field,reason}`, `hasOwn` по индексам массивов — по коду выглядят выполненными.
- Запрет reserved keys (`id`/`tenant_id`/…) для *system* через тот же валидатор — **намеренно** по тексту задачи («своя проверка полей не писать»; platform invariants вне настраиваемой схемы). Расхождение с перечнем колонок в `docs/11-ENTITY-ENGINE.md` — продуктовое, не дефект этой реализации относительно FND-CORE-1.

### FND-DB-6 — соответствие спеке (кроме вакуума п.4 в тестах)

- Форма как у select (qualified table + whereEquals + allowedColumns); `limit`/`offset`/`orderBy`/`columns` игнорируются; пустой `allowedColumns` отвергается; Result / no-mutate / без отражения входа в ошибках — ок.
- Вызывающих в `apps/**` ещё нет — только экспорт API.

### Регрессии и вакуум

- В новых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / пустых `catch` (статический разбор).
- Единственный заметный вакуум — находка 1 (мульти-допуск field/reason).
- Agents chore (FND-CTR-10 inbox по прошлому аудиту, FND-API-14 замечание, архив отчётов, VALIDATION-REPORT) — вне code-risk поверхности этого аудита.

### semgrep

- `--config=auto` по `packages/core/src/entity-schema.ts` и `packages/db/src/count-query.ts` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-45ab835d` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-45ab835d.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) ужесточить assert в count-query §Req4 до точного `whereEquals`/`column_not_allowed|duplicate_column`; (2) опционально: `hasOwn` при чтении полей `unknown` spec в `buildCountQuery` |
| Prior | новый функционал FND-CORE-1 + FND-DB-6; критических/высоких нет |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 1          |
