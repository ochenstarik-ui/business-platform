# Post-merge audit — grok — 5aa7d2ff

- **Аналитик:** grok
- **Диапазон:** `fe0f6a786fc271b3d1400983d14c384469728718..5aa7d2ff5a4bbd6075d355c15792fb514466529f`
- **Короткий SHA:** `5aa7d2ff`
- **Merge tip:** 5aa7d2f — Merge PR #322 `chore(agents): замечание приёмки FND-API-21 и задача FND-CORE-11`; в диапазоне также влиты FND-CORE-10 (PR #320, точные field/reason в негативных тестах ядра), архив audit-fe0f6a78 (#321), диспетч FND-CORE-11 / замечание приёмки FND-API-21
- **Объём diff (apps/ + packages/src + api/ + scripts/):** **пусто** — production-код не менялся
- **Объём diff (тесты):** `packages/core/tests/events.test.ts`, `packages/core/tests/outbox.test.ts` (+15 ужесточённых негативных проверок, FND-CORE-10)
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` / `--stat` / `--name-only`; сверка ожидаемых `field`/`reason` с `packages/core/src/events.ts` и `packages/core/src/outbox.ts` (read-only); статический поиск `skip`/`it.fails`/`parseFloat`/XSS-паттернов в изменённых тестах; `npm test`/`vitest` в worktree не стартовал — выводы по diff и статике

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата. Собственный done `FND-CORE-10-negative-precision.md` — контекст задачи в этом же диапазоне.

## Находки

Новых находок по коду диапазона **нет**.

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Проверил money-пути в diff: чисто. В диапазоне нет изменений `money` / qty / `parseFloat` / `Number(...)` на денежных путях / `toFixed` / графиков. Тестовый float в `computeRetryDelayMs(..., random)` — джиттер `[0,1]`, не деньги.

### Изоляция арендаторов / RLS / SQL / секреты / XSS / ReDoS

- Проверил tenant/RLS/SQL/секреты/XSS/ReDoS в diff: чисто. Нет SQL, HTML, regex из ввода, credentials. Diff — только тесты ядра и agents-docs.

### Локали / хост

- Проверил UI-строки / TZ / locale хоста в diff: чисто. Нет новых UI-ключей, `localeCompare`, зависимости от пояса/локали хоста.

### Регрессии и вакуум (основной code surface диапазона)

- **FND-CORE-10:** 15 негативов в `events.test.ts` (6) и `outbox.test.ts` (9) ужесточены с «только `isErr` / `toThrow(ValidationError)`» до точных `field` + `reason`. `delivery-batch.test.ts` / `partition.test.ts` в diff не менялись (исполнитель: негативы уже через точный `detailsOf` / field+reason).
- Сверка с `packages/core/src`: все заявленные пары (`type`/`invalid_event_type`, `requestId`/`empty`, `schemaVersion`/`invalid_schema_version`|`incompatible_schema_version`, `idempotencyKey`/`idempotency_conflict`, `state`/`illegal_delivery_transition`, `random`/`out_of_range`, `nextAttemptAtMs`/`retry_not_due`, `eventId`/`partition_order_violation`, `partitionKey`/`empty`) совпадают с исходниками. `packages/core/src/**` в диапазоне не трогался.
- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only`.
- Анти-вакуум: раньше зелёные при любой `ValidationError`/`ConflictError`; теперь регрессия поля/причины ломает гейт. Расхождений «ожидание ≠ факт» в отчёте исполнителя нет — подтверждено статикой.
- Production-регрессий в диапазоне нет (нет изменений `apps/**`, `packages/*/src/**`, `api/**`, `scripts/**`).

### Docs в диапазоне (вторично)

- `agents/grok/done/audit-fe0f6a78.md` — архив предыдущего пост-мерж аудита (находка высокая по FND-API-20 moduleHost до Bearer — **не закрыта этим диапазоном**, кода API здесь нет).
- `agents/pair3/coder-inbox/FND-API-21-REVIEW-FINDING.md` — замечание приёмки: ветка `pair3/module-access` **не влита**; `resolveModuleRequiredPermission` всегда `undefined` на реальном `ModuleHost`. Это постановка follow-up, не код этого merge.
- `agents/grok/inbox/FND-CORE-11-uncovered-exports.md` — новая задача на покрытие 15 экспортов ядра тестами (в т.ч. `roundMoney` / `validateRational` / `parseCurrencyCode`) — диспетч, не код.
- `VALIDATION-REPORT.md` — пересчёт метаданных комплекта.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-5aa7d2ff` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-5aa7d2ff.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Довести FND-API-21 по замечанию приёмки (реальные права на ModuleHost) — закрывает высокую из audit-fe0f6a78. (2) FND-CORE-11 — закрепить контракты непокрытых экспортов. |
| Prior | audit-fe0f6a78: высокая moduleHost до auth — **открыта** (код не в этом диапазоне); FND-CORE-10 вакуум в events/outbox — **улучшен** этим мержем |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 0          |
| info       | 0            | 0          |

**Clean** по коду диапазона: только тесты (анти-вакуум) + agents-docs. Код приложения не менялся. PR не открывался.
