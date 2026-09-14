# Post-merge audit — grok — 9e367d21

- **Аналитик:** grok
- **Диапазон:** `d913c1475fd2a1c70ae34c56b5668385f33f6fb6..9e367d21995b2142c7bcffc23ca765f7e7b541e5`
- **Короткий SHA:** `9e367d21`
- **Merge tip:** 9e367d2 — Merge PR #313 `chore(agents): контрольный список постановщика + FND-DB-13`; в диапазоне также влиты FND-CTR-13 (`buildModuleCatalogEntry`), FND-DB-12 (`exclude-deleted` в count/scoped-select), FND-API-19 (`resolveSlotContributions`), FND-CORE-7 (`derivePartitionKey` / `parsePartitionKey`)
- **Объём diff (apps/ + packages/):** `apps/api/src/slot-contributions.ts` + тесты; `packages/contracts/src/catalog-entry.ts` + экспорт + тесты; `packages/core/src/partition.ts` + экспорт + тесты; `packages/db/src/count-query.ts`, `packages/db/src/scoped-select.ts` + тесты
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по пяти фичам; чтение полных исходников и тестов; сверка с `agents/pair2/coder-inbox/FND-DB-13-count-tenant.md` и `agents/TASK-CHECKLIST.md` (docs в том же диапазоне, не audit-отчёты чужих аналитиков); `npm test`/`vitest` в worktree не стартовал (нет локального vitest/node_modules) — выводы по diff и статике

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Высокая — `buildCountQuery` без арендатора: COUNT по всем организациям

**Суть:** FND-DB-12 сделал `deletedAtColumn` обязательным и по умолчанию добавляет `"deleted_at" IS NULL`, но в `CountQuerySpec` по-прежнему **нет** `tenantColumn`. Условие по арендатору никуда не попадает: при `includeDeleted: true` и пустом `whereEquals` получается голый `SELECT COUNT(*) FROM "users"`; при обычном вызове — `… WHERE "deleted_at" IS NULL` (или + whereEquals), всё равно без tenant. Число строк — утечка: UI «найдено N» может отражать чужие организации. Soft-delete без арендатора создаёт ложное ощущение «закрытого» builder'а. В том же merge постановщик уже выложил `FND-DB-13` и пункт fail-closed в `TASK-CHECKLIST` — это подтверждает дефект, а не снимает его с диффа FND-DB-12.
**Место:** `packages/db/src/count-query.ts` ~6–14 (спека без tenant), ~83–98 (сборка WHERE только из deleted_at + whereEquals); тесты закрепляют SQL без арендатора, напр. `packages/db/tests/count-query.test.ts` ~66–72, ~145–152, ~366–373 (`SELECT COUNT(*) FROM "users"` при `includeDeleted: true`).
**Сценарий отказа:** список контактов/счетов зовёт `buildCountQuery` для пагинации без ручного `whereEquals: [tenantColumn]` → пользователь видит «найдено 312» при 12 своих строках и оценивает объём чужих данных через штатный UI.
**Уверенность:** подтверждено (код + тесты + FND-DB-13 в том же диапазоне)
**Severity:** высокая

### 2. Низкая — вакуум в негативных тестах count/scoped-select: OR-списки `field`/`reason`

**Суть:** хелпер `assertValidationError` в обоих тест-файлах принимает **массив** ожидаемых `field` и/или `reason` и проверяет лишь `toContain`. Негативные кейсы (колонка вне `allowedColumns`, дубли whereEquals и т.п.) зелёные при любом из перечисленных кодов — в том числе не том, что зафиксирован контрактом соседних brick'ов (`tenantColumn`/`deletedAtColumn`/`whereEquals` vs `column`/`where`/`columns`).
**Место:** `packages/db/tests/count-query.test.ts` ~27–55 (хелпер), примеры OR ~770–878; `packages/db/tests/scoped-select.test.ts` ~35–60 (хелпер), примеры ~381–411, ~562–578.
**Сценарий отказа:** регрессия меняет `field: 'deletedAtColumn'` на `column` (или `whereEquals` на `where`) — гейт остаётся зелёным, вызывающий код, ветвящийся по точному `{field,reason}`, ломается незаметно.
**Уверенность:** подтверждено (статический разбор тестов)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` на money-путях / `toFixed`. Поле `total_cents` встречается только как имя колонки в SQL-тестах scoped-select — не вычисляется. `entityCount` / `hiddenCount` / длины массивов — счётчики каталога/доступа, не money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-DB-12 scoped-select:** `tenantColumn` обязателен; `buildTenantScope` всегда первым в WHERE (`$1`); `deleted_at IS NULL` по умолчанию; `deletedAtColumn`/`tenantColumn` нельзя продублировать в `whereEquals`; идентификаторы через `quoteIdentifier` / `quoteQualifiedIdentifier`; значения — плейсхолдеры. Инвариант «tenant всегда в SQL» покрыт тестами.
- **FND-DB-12 count-query:** soft-delete и quoting в порядке; **арендатор отсутствует** — см. находку 1 (не «чисто»).
- **FND-API-19:** фильтрация вкладов по `allowedModuleIds`; `hiddenCount` без имён скрытых модулей; ошибки только `{field,reason}` без отражения сырого slot (тесты non-reflection). SQL/RLS нет.
- **FND-CTR-13 / FND-CORE-7:** чистые функции; SQL нет. Catalog не утекает entity/event names, apiPrefix, paths (только counts + permission/dependency ids по спеке). Partition charset исключает `:`; ошибки parse без сырого key.
- Секретов/credentials в code diff нет (только тестовые фикстуры `secret*` для non-reflection). HTML/XSS-поверхностей нет.

### Локали / хост

- Сортировка permissions/dependencies в catalog — через `<`/`>` (`compareAscending`), `localeCompare` запрещён комментарием и тестом. Partition / slot-contributions / SQL builders не зависят от TZ/locale хоста. Пар ключей ru/en в diff не добавлялось (нет UI-строк).

### Регрессии и вакуум

- В пяти новых/расширенных тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Широкий `catch` в slot-contributions и catalog-entry мапит в `ValidationError` (контракт «не throw») — не silent swallow пустым catch без возврата.
- `derivePartitionKey`: lowercasing только `aggregateType`; IDs case-sensitive; `partitionKey()` ValidationError пробрасывается; ветка `throw caught` для не-ValidationError на текущем `partitionKey` недостижима (тот бросает только ValidationError) — отдельно не эскалируется.
- FND-API-19: порядок вкладов как в указателе; absent slot → пустой ok + `hiddenCount: 0`; duplicate allowed ids не влияют на filter Set.
- FND-CTR-13: `requiredModuleIds` только из `dependencies` (optional исключены); `configurable` от наличия `settingsSchema`; deep freeze.
- OR-vacuum в assertValidationError — см. находку 2.
- Локальный прогон тестов в этом worktree не выполнен (нет vitest/node_modules); опираться на гейт мержа / статический разбор.

### Docs в диапазоне (вторично)

- `agents/pair2/coder-inbox/FND-DB-13-count-tenant.md` — уже поставленная правка ровно на находку 1 (обязательный `tenantColumn` + `buildTenantScope` первым).
- `agents/TASK-CHECKLIST.md` — fail-closed для полей, чьё отсутствие расширяет выдачу (арендатор / отметка удаления); урок из этой серии заданий.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-9e367d21` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-9e367d21.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Закрыть FND-DB-13: обязательный tenant в `buildCountQuery` + инвариант «нет SQL без арендатора». (2) Ужесточить негативные тесты count/scoped-select до одного точного `{field,reason}`. |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 1            | 0          |
| средняя    | 0            | 0          |
| низкая     | 1            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
