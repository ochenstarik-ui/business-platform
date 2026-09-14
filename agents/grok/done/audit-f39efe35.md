# Post-merge audit — grok — f39efe35

- **Аналитик:** grok
- **Диапазон:** `719aed3f62540e99bce42f1077a8f3f060421f7f..f39efe3535c7210706aa376470d75225b8cbca81`
- **Короткий SHA:** `f39efe35`
- **Merge tip:** f39efe3 — Merge PR #306 `feat(core): возврат отравленных доставок в очередь (FND-CORE-6)`; в диапазоне также влиты FND-API-18 (`buildModuleUninstallPlan`), FND-DB-11 (`buildSoftDeleteQuery`), FND-CTR-12 (`resolvePromoteRoute`)
- **Объём diff (apps/ + packages/):** `packages/core/src/outbox.ts` + тесты; `apps/api/src/module-uninstall-plan.ts` + тесты; `packages/db/src/soft-delete.ts` + экспорт + тесты; `packages/contracts/src/resolve-promote.ts` + экспорт `MODULE_ID_RE` + тесты
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по четырём фичам; чтение полных исходников и тестов; сверка с текстами задач FND-* в `agents/*/done` (не audit-отчёты); `npm test`/`vitest` в worktree не стартовал (нет локального `vitest`/node_modules) — выводы по diff и статике

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — вакуум в soft-delete тестах: OR-списки допустимых `field`/`reason`

**Суть:** хелпер `assertValidationError` в `packages/db/tests/soft-delete.test.ts` для ряда негативных кейсов принимает **массив** ожидаемых `field` и/или `reason` и проверяет лишь `toContain` по фактическому значению. Из-за этого тест зелёный, если реализация вернула любой из перечисленных кодов — в том числе не тот, что зафиксирован спекой FND-DB-11 (например `field: 'identifier'` / `empty_part` вместо явной ошибки по `table`). Мутация, подменяющая точный контракт ошибки на соседний reason, может не пойматься.
**Место:** `packages/db/tests/soft-delete.test.ts` ~37–72 (хелпер); примеры OR-ожиданий ~368, ~430, ~562, ~593 (`['empty_part','required','invalid_name']`), ~606, ~626, ~640.
**Сценарий отказа:** регрессия меняет reason пустого `table` с `empty_part` на произвольный из списка / меняет `field` с `deletedAtColumn` на `column` — гейт остаётся зелёным, а вызывающий код, ветвящийся по точному `{field,reason}`, ломается незаметно.
**Уверенность:** подтверждено (статический разбор тестов)
**Severity:** низкая

### 2. Низкая — ветка `routes_removed` через `Math.max` с манифестом почти не покрыта

**Суть:** после подсчёта маршрутов по mount-таблице код делает `routesRemovedCount = Math.max(routesRemovedCount, m.routes.length)` по манифесту снимаемого модуля. Тесты FND-API-18 проверяют `routes_removed` почти исключительно по записям в `table` без поля `routes` (дефолт «+1 за mount») и не фиксируют отдельно случай, когда длина `manifest.routes` **больше** суммы mount-маршрутов (завышение impact) или когда манифест должен перебить заниженный mount-счётчик. Ветка `Math.max` фактически без мутационно-чувствительного теста.
**Место:** `apps/api/src/module-uninstall-plan.ts` ~397–417; тесты `apps/api/tests/module-uninstall-plan.test.ts` ~709–754 (только table mounts).
**Сценарий отказа:** манифест объявляет 10 `routes`, в table одна запись без `routes` → impact `routes_removed: 10` при фактически одном mount; либо наоборот — правка/удаление `Math.max` не ломает текущие тесты, и расхождение table↔manifest проходит гейт.
**Уверенность:** подтверждено (код + пробел в тестах)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях. Четыре фичи — outbox state machine, SQL soft-delete builder, uninstall impact plan, promote route resolve. Денежных типов/полей в diff нет.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- **FND-DB-11:** `buildSoftDeleteQuery` всегда включает `tenantColumn` в `WHERE` первым среди условий; пустой `whereEquals` отвергается (`required`) — защита от tenant-wide soft delete; идентификаторы только через `quoteQualifiedIdentifier` / `quoteIdentifier`; значения — `$n` + `parameterOrder` (`deleted_at`, tenant, where…). `NOW()` / `CURRENT_TIMESTAMP` / `Date.now()` в SQL нет (отметка времени — параметр вызывающего). Исключение уже soft-deleted из SELECT (`deleted_at IS NULL`) по спеке **вне** этой задачи — не дефект diff.
- **FND-CORE-6 / FND-CTR-12 / FND-API-18:** SQL/RLS/tenant-scoped запросов нет; чистые функции. Ошибки ValidationError — только `{field, reason}` без отражения сырых id/target/moduleId (тесты uninstall на non-reflection секрета; promote — по спеке без id в ошибках). HTML/XSS-поверхностей в diff нет.

### Локали / хост

- Сортировка `impacts` в uninstall — через `<`/`>` (localeCompare запрещён комментарием и спекой). Outbox / soft-delete / resolve-promote не зависят от TZ/locale хоста. Пар ключей ru/en в diff не добавлялось.

### Регрессии и вакуум

- В четырёх новых/расширенных тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Пустых `catch {}` без возврата ошибки нет: uninstall имеет широкий `catch`, мапящий исключение в `ValidationError` (зеркало `module-install-plan`, требование «throw нет») — не silent swallow.
- FND-CORE-6: переход `poisoned → pending` с reset `attemptCount`/`lastErrorKind`/`nextAttemptAtMs`, флаг `breaksPartitionOrder` при сохранении requeue — соответствует спеке; `poisoned → sending` по-прежнему запрещён; старый тест «Cannot restart a poisoned record» через `beginSending` остаётся валидным.
- FND-CTR-12: пара `sourceModuleId`+`target`, `ambiguous_route`, `unavailable` до поиска в routes, `hasOwn`, freeze — по спеке.
- FND-API-18: `optionalDependencies` не влияют на `dependent_modules`/`safe`; `safe` только от dependent_modules; `manifests` по контракту задачи — манифесты **уже установленных** модулей (пересечение с `table` внутри функции не требуется спекой).
- Локальный прогон тестов в этом worktree не выполнен (нет установленного vitest/node_modules); опираться на гейт мержа / статический разбор.

### Прочее по реализации (не дефект)

- `requeuePoisoned` намеренно **не** блокирует requeue при `breaksPartitionOrder: true` — решение за вызывающим (FND-CORE-6 п.5).
- Soft-delete вызывает `buildTenantScope` для валидации колонки арендатора, а фактический `WHERE` собирает через `buildWhereEquals([tenant, ...whereEquals], …, 2)` — тот же паттерн, что у scoped-write delete; SQL `UPDATE … SET … = $1 WHERE …` — ожидаемая оркестрация кирпичей.
- Широкий `catch` в uninstall при `stage === 'manifests'` может теоретически замаскировать throw на этапе подсчёта impacts как `manifests/invalid_type`; при валидированных входах бросков не ожидается, паттерн совпадает с install-plan — отдельно не эскалируется.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-f39efe35` (только этот md; **без PR**) — коммит/push делает parent |
| Путь отчёта | `agents/grok/done/audit-f39efe35.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Ужесточить soft-delete негативные тесты до одного точного `{field,reason}` по спеке. (2) Добавить тест `routes_removed`, где `manifest.routes.length` ≠ сумме mount-маршрутов, и явно зафиксировать правило `Math.max` (или убрать max в пользу одного источника истины — table). |
| Prior | n/a для этого диапазона |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 2            | 0          |

Код приложения не менялся. PR не открывался.
