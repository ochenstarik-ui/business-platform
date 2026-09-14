# Post-merge audit — grok — fc459005

- **Аналитик:** grok
- **Диапазон:** `a3aed374ef9aeefde225b2c73182c2b421637006..fc4590050379c4239793a53a7e089c858db19dea`
- **Короткий SHA:** `fc459005`
- **Merge tip:** fc45900 — Merge PR #290 `chore(agents): раздать pair FND-CORE-4 + архив отчёта` from `dispatch/core4`
- **Код в диапазоне:** FND-API-15 `buildModuleRegistryEvent` (`apps/api/src/module-registry-event.ts` + тесты), FND-CORE-3 `validateEntityRecord` (`packages/core/src/entity-record.ts`, экспорт в `packages/core/src/index.ts` + тесты). Agents: inbox→done FND-API-15 / FND-CORE-3, новые FND-CORE-4 / FND-DB-9 / FND-API-16, архив `audit-a3aed374.md`, VALIDATION-REPORT.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; локальная симуляция mirror-логики чтения полей `buildModuleRegistryEvent` (Object.prototype pollution + `Object.create(proto)`); semgrep OSS (`--config=auto`) по двум новым исходникам — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — `buildModuleRegistryEvent` читает `moduleId`/`from`/`to`/`occurredAt` по цепочке прототипа без own-property

**Суть:** после проверки «это объект» код берёт поля обычным доступом (`candidate.moduleId` и т.д.) без `Object.hasOwn` / `Object.prototype.hasOwnProperty.call`. Из-за этого:
1. `Object.create({ moduleId, from, to, occurredAt })` с пустыми own-полями принимается и строит событие по унаследованным значениям.
2. После отравления `Object.prototype` теми же ключами даже литерал `{}` проходит валидацию и отдаёт Ok-событие (идемпотентный ключ считается уже по отравленным значениям).
Контраст: соседний `validateEntityRecord` в том же мерже читает только own-свойства и имеет dedicated prototype-тесты; у `module-registry-event` таких тестов нет.
**Место:** `apps/api/src/module-registry-event.ts` ~94–117 (`candidate.moduleId` / `.from` / `.to` / `.occurredAt`)
**Сценарий отказа:**
1. Где-то в процессе есть gadget отравления `Object.prototype` → вызов `buildModuleRegistryEvent({})` внезапно Ok с чужим `moduleId` и переходом, событие уходит в проекцию/outbox.
2. Либо вызывающий передаёт объект с неожиданным прототипом без own-полей → событие строится не из «того, что лежит на объекте», а из прототипа.
**Уверенность:** подтверждено (локальная симуляция mirror-логики: `{}` до pollution → отказ; после pollution → Ok `ru.krona.polluted` / `installed→enabled`; `Object.create(proto)` с пустыми own → Ok; вариант с `hasOwn` на всех четырёх ключах закрывает оба кейса)
**Severity:** низкая (нужен отдельный pollution gadget или странный прототип; значения всё равно проходят regex/enum/календарь; паттерн того же класса, что в прошлом аудите у `buildTenantScope`)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- `validateEntityRecord` для `money` / `integer` делегирует в принятый `coerceFieldValue` → `BigInt` по `MONEY_RE`/`INTEGER_RE` (`^[+-]?\d+$`), без `Number` / `parseFloat` / `toFixed`.
- Тип результата `string | bigint | boolean`; тесты явно держат значения выше `Number.MAX_SAFE_INTEGER` как bigint.
- В `module-registry-event` денежных путей нет; `Number(...)` только на календарных компонентах ISO-даты (не деньги).

### Изоляция / SQL / RLS / секреты / XSS

- SQL/RLS/tenant в diff нет.
- Секретов в code-diff нет (в тестах только фиктивные `internalSecrets` / `sensitive-token-*` / `4111…` для проверки, что они не попадают в `ValidationError` / JSON ошибки).
- XSS/HTML/UI в diff нет.
- `buildModuleRegistryEvent` отдаёт ровно 6 полей события, лишний ввод не протекает; `idempotencyKey` = SHA-256 hex (64), без секретов ядра.

### Локали / TZ хоста

- `occurredAt` валидируется своим regex + календарём (високосные 1900/2000/2024), без `Date.now()` / `new Date()` / `Date.parse` / `toLocale*`.
- `missingOptional.sort` — сравнение строк `<`/`>`, не `localeCompare`.
- `MODULE_ID_RE` совпадает с `module-permissions.ts`.

### Вакуумные тесты / регрессии

- Тесты `entity-record` и `module-registry-event` плотные: ветки отказа с точным `{field,reason}`, money bigint, утечки в ошибках, отсутствие `Date.now` (spy), freeze результата.
- `not.toThrow()` рядом с проверкой `Result` — не вакуум.
- `skip` / `it.fails` / пустые `catch` в новых тестах не найдены.
- Намеренно (по FND-API-15): принимаются **все** пары `from !== to`, в т.ч. рёбра вне FSM `module-lifecycle` (`installed→disabled`, `enabled→installed`, `failed→enabled`). Это не баг относительно принятого ТЗ; потребителям события нельзя считать его доказательством допустимого lifecycle-перехода — только факт «from≠to + валидные enum». Ужесточение под `TRANSITIONS` — отдельная задача, если понадобится.

### Прочее по `validateEntityRecord`

- Own-only обход входа и схемы, отказ на unknown keys / sparse `fields`, deepFreeze результата, проброс `reason` coerce под `field:'input'` (как в финальном контракте задачи) — замечаний нет.
