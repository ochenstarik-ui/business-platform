# Post-merge audit — grok — b3af6b35

- **Аналитик:** grok
- **Диапазон:** `049a6e173915fb1f16144e811b366c8c4f5860b6..b3af6b354877e88263b8725bad9aa159140bf148`
- **Короткий SHA:** `b3af6b35`
- **Merge tip:** b3af6b35 — Merge PR #218 feat(api): resolveModuleRequest (FND-API-4) from pair3/module-request
- **Объём diff:** `apps/api/src/module-request.ts` (+140), `apps/api/tests/module-request.test.ts` (+893), agents/pair3 chore inbox→done
- **Дата:** 2026-09-13 (UTC+7)
- **Инструменты:** ручной разбор `git diff` + связанных `module-route.ts` / `module-permissions.ts` (только чтение контрактов); semgrep OSS (--config=auto) по `module-request.ts` — без находок; `vitest`/`npm test` не запускались (нет установленного `vitest` в worktree) — выводы по тестам статические

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Низкая — записи registry читаются без `hasOwn` (дыры в declared prototype-safety)

**Суть:** внешний `input` для `table` / `registry` / `grantedPermissions` / `requiredPermission` проверяется через `Object.prototype.hasOwnProperty.call`, но элементы `registry.permissions` матчятся и читаются как `(p).permission` / `registered.moduleId` без `hasOwn`. Объект `Object.create({ permission, moduleId })` без собственных полей проходит `.find` и может повлиять на `forbidden` vs `dispatch`, если в host попадёт искажённый registry (не из `buildModulePermissionRegistry`).
**Место:** `apps/api/src/module-request.ts` ~111–124 (`.find` по `permission`, сравнение `registered.moduleId`)
**Сценарий отказа:** вредоносный/ошибочный registry с permission-объектами, у которых `permission`/`moduleId` только в прототипе, проходит structural check (`permissions` — массив) и искажает решение авторизации на границе host→module.
**Уверенность:** подтверждено (код-путь; штатный builder кладёт own-properties — риск ниже при единственном продюсере)
**Severity:** низкая

### 2. Средняя — omit `requiredPermission` = dispatch без проверки прав (латентный footgun проводки)

**Суть:** по Req.4 совпадение маршрута при отсутствии `requiredPermission` всегда даёт `dispatch`, независимо от `grantedPermissions` (в т.ч. `[]`). В самом diff это соответствует ТЗ FND-API-4 и покрыто тестами. Но задача прямо пишет, что решение «стоит перед данными тенанта», а в дереве `apps/` пока **нет** call-site кроме тестов. Любая будущая HTTP/server-проводка, забывшая проставить `requiredPermission` на защищённый маршрут, получит полный bypass авторизации при валидном mount.
**Место:** `apps/api/src/module-request.ts` ~100–108; тесты Requirement 4 (`requiredPermission` omitted / explicit `undefined`)
**Сценарий отказа:** adapter монтирует `resolveModuleRequest` для `/api/v1/...` и передаёт только pathname/table/registry/grants → любой аутентифицированный (или даже анонимный, если grants пустой допустим выше) запрос к включённому модулю уходит в `dispatch` без permission gate.
**Уверенность:** подозрение (поведение спекой разрешено; дефект проявится на wiring, не в этом merge как runtime-баг)
**Severity:** средняя (для follow-up на подключении к server; не блокер самой функции)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В diff нет денежных путей, `number`/`parseFloat`/`toFixed` по суммам — N/A.

### Изоляция / RLS / tenant / SQL / секреты / XSS

- Чистая функция маршрутизации+прав; SQL/секретов/XSS/ReDoS-поверхностей в новом коде нет.
- Tenant/RLS не в scope этого слоя; изоляция останется на caller/DB — в этом diff не регрессирует.
- Ошибки — только `{ field, reason }` без reflected raw input (есть кейс с malicious payload в grantedPermissions).

### Права / fail-closed (когда `requiredPermission` задан)

- Неизвестное право → `forbidden`; чужой `moduleId` в registry → `forbidden`; пустые grants → `forbidden`; пустая строка required → `forbidden`.
- Порядок 404 → 503 → forbidden соблюдён в коде и тестах Requirement 6 (disabled важнее прав).
- Stolen-permission defense (`billing.*` на staff path) покрыта.

### Локали

- UI-строк / locale keys в diff нет — N/A.

### Регрессии и вакуум тестов

- Статический разбор `module-request.test.ts`: нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip`.
- Покрытие: валидация input, prototype own-property на корне input, matcher error pass-through, not_found/unavailable/dispatch/forbidden, precedence, freeze/immutability/extra fields — выглядит мутационно-чувствительным, не вакуумным.
- Живой `npm test` в этом прогоне не гонялся (нет `node_modules`/vitest в worktree).

### semgrep

- `semgrep --config=auto` по `apps/api/src/module-request.ts` — чисто.

### Прочее

- Agents chore (pair3 inbox→done) на код runtime не влияет.
- Callers `resolveModuleRequest` вне тестов в `apps/`/`packages/` на tip — не найдены (ожидаемо до server wiring).

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-b3af6b35` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-b3af6b35.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) при wiring в server — обязательный `requiredPermission` на все не-public маршруты + тест/lint на забытый omit; либо явный маркер public-route вместо «тишины»; (2) `hasOwn` (или нормализация через builder-only invariant) для полей элементов `registry.permissions` |
| Prior | N/A для этого SHA |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 1          |
| низкая     | 1            | 0          |

Код приложения не менялся. PR не открывался.
