# Post-merge audit — grok — f7961cfb

- **Аналитик:** grok
- **Диапазон:** `45ab835d7343317c72d7654e26912b71e7b455b1..f7961cfbe6b719a394fe8f03a29cb02b59a15872`
- **Короткий SHA:** `f7961cfb`
- **Merge tip:** f7961cf — Merge PR #281 `chore(agents): три задачи простаивающим полосам` from `dispatch/round-next` (в диапазоне также код-мержи #280 FND-API-14 route-state, #279 FND-CTR-10 nested unsafe keys)
- **Объём diff (код):** `apps/api/src/module-{host,mount,request,route,snapshot}.ts` + тесты; `packages/contracts/src/validate-promote.ts` + тесты. Agents: inbox/done переносы FND-CTR-10 / FND-API-14 / новые FND-CORE-2, FND-DB-7, FND-API-15.
- **Дата:** 2026-09-14 (UTC+7)
- **Инструменты:** ручной разбор `git diff` диапазона; локальная симуляция `safeValidateAndClonePayload` (diamond/exotic/sparse/Date/Map); semgrep OSS (`--config=auto`) по изменённым src — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — внутренний `reason` (`module_disabled` / `module_failed`) теряется в `resolveModuleRequest`

**Суть:** `matchModuleRoute` при `unavailable` возвращает `statusCode: 503` и `reason` из `resolveModuleAvailability` (`module_disabled` vs `module_failed`). `resolveModuleRequest` при `match.kind === 'unavailable'` собирает решение только как `{ kind: 'unavailable', moduleId }` — `reason`/`statusCode` отбрасываются. Дальше `toModuleHttpResponse` / `ModuleHost.handle` видят лишь факт недоступности; различение причин для логов/панели (явное требование FND-API-14) на этом пути недоступно. HTTP-тело при этом корректно: `{ status: 'module_unavailable' }` без `reason` (тесты host это фиксируют).
**Место:** `apps/api/src/module-request.ts` ~96–97; контраст с `apps/api/src/module-route.ts` ~135–144; потребление в `apps/api/src/module-http.ts` ~74–83
**Сценарий отказа:**
1. Модуль в `disabled` и модуль в `failed` оба дают наружу одинаковый 503 + `module_unavailable`.
2. Панель/лог, смотрящие только на `ModuleDecision` / HTTP outcome, не могут отличить выключение от аварии — хотя маршрутизатор уже вычислил разный `reason`.
**Уверенность:** подтверждено (чтение цепочки route → request → http + тест host «reason does not leak»)
**Severity:** низкая (наблюдаемость / неполная передача внутреннего reason; утечки наружу нет, безопасность ответа в порядке)

### 2. Низкая — legacy `enabled` в mount/host молча игнорируется, в snapshot — жёсткий отказ

**Суть:** `buildModuleSnapshot` отвергает таблицу с полем `enabled` без `state` (`invalid_type`) — по замечанию приёмки. `buildModuleMountTable` / `createModuleHost` поле `enabled` не читают: при его наличии и отсутствии `state` подставляется дефолт `'installed'` → снаружи 404 (`kind: 'none'`), а не 503 как у бывшего `enabled: false`. Намеренный breaking FND-API-14 (дефолт не `enabled`), но слои расходятся: analytics-снимок падает громко, маршрутизация тихо «прячет» модуль.
**Место:** `apps/api/src/module-mount.ts` ~78–90; `apps/api/src/module-host.ts` ~69–73; контраст `apps/api/src/module-snapshot.ts` ~80–84 + тест `rejects input with legacy enabled field` ~673–691
**Сценарий отказа:**
1. Вызов mount с `{ id, apiPrefix, enabled: false }` (старый контракт) → state=`installed` → 404 вместо прежнего 503.
2. Тот же legacy-вход в snapshot → ValidationError; поведение двух API расходится на одном миграционном кейсе.
**Уверенность:** подтверждено (код + тесты default installed / reject legacy в snapshot)
**Severity:** низкая (миграционный footgun; fail-closed к скрытию трафика, не к открытию)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в diff нет. `number` / `parseFloat` / `toFixed` по суммам отсутствуют.

### Изоляция / SQL / RLS / секреты / XSS

- SQL/RLS/tenant в diff не затрагиваются.
- FND-CTR-10: рекурсивный обход `__proto__` / `constructor` / `prototype`, нестандартных прототипов, циклов (`Set` visited), глубины `MAX_PAYLOAD_DEPTH=64`; clone+freeze в одном проходе; Proxy/getter throws → `unsafe_key`.
- Ошибки payload — только `{ field: 'payload', reason: 'unsafe_key' }` без пути/значений (тест Req 5).
- HTTP: `reason` модульной недоступности в тело ответа не попадает (host-тесты disabled/failed).
- Секретов в code-diff нет.

### Локали / TZ

- Сортировка префиксов/id через сравнение строк `<` / `>`, не `localeCompare`. `Date` / `toLocale*` в diff нет.

### FND-API-14 — маршрутизация по `ModuleState`

- `MountedModule.enabled` заменён на `state`; решение через `resolveModuleAvailability` (без дубля таблицы).
- `enabled` → match; `disabled`/`failed` → unavailable 503; `installed` → `none` (404, неотличимо снаружи).
- Дефолт mount/host при отсутствии state: `'installed'` (не `'enabled'`) — по задаче, покрыто тестами.
- Snapshot: `enabled === (state === 'enabled')` строго; `installed`/`failed` → `enabled: false` (acceptance rework).

### FND-CTR-10 — вложенные опасные ключи

- Рекурсия по объектам и массивам; diamond/shared ref отвергается как цикл (осознанно в отчёте кодера — «графовый алиасинг»).
- Exotic own-keys на массиве: unsafe во вложенном объекте ловится; в clone экзотика не копируется (симуляция).
- Date/Map и пр. с чужим прототипом → `unsafe_key`.
- Циклы: self / mutual / array / deep — тесты требуют отказ без зависания (reason — непустая строка; для proto-кейсов — точный `unsafe_key`).

### Регрессии и вакуум

- В новых/изменённых тестах нет `skip` / `it.fails` / `todo` / `xit` / пустых catch (статический разбор).
- Хелпер `createTestTable` в `module-snapshot.test.ts` мапит legacy `enabled` → `state` только для фикстур; прод-путь reject legacy покрыт отдельным тестом — не вакуум дефекта.
- Cycle-тест не фиксирует точный reason `unsafe_key` (только непустая строка) — лёгкая слабость калибровки, не вакуум отказа.
- Agents chore (inbox/done, VALIDATION-REPORT) — вне code-risk поверхности.

### semgrep

- `--config=auto` по изменённым `apps/api/src/module-*.ts` и `packages/contracts/src/validate-promote.ts` — чисто.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-f7961cfb` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-f7961cfb.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) протащить `reason` (и при желании `statusCode`) через `ModuleDecision.unavailable` для логов/панели, по-прежнему не кладя в HTTP body; (2) на период миграции — либо отвергать legacy `enabled` в mount/host как в snapshot, либо явно задокументировать silent-ignore → installed |
| Prior | критических/высоких в диапазоне нет; FND-API-14 и FND-CTR-10 по сути закрывают заявленный scope |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| critical   | 0            | 0          |
| high       | 0            | 0          |
| medium     | 0            | 0          |
| low        | 2            | 0          |
| info       | 0            | 0          |

**Вердикт:** код-мерж FND-API-14 + FND-CTR-10 выглядит аккуратно: fail-closed дефолт state, нет утечки reason наружу, рекурсивный анти-prototype/cycle на payload. Две низкие находки — наблюдаемость reason после request-слоя и расхождение legacy `enabled` между snapshot и mount/host.
