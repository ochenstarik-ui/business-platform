# Post-merge audit — grok — 076a3f91

- **Аналитик:** grok
- **Диапазон:** `e3ef98806a27df356a050cccc83d638fabd02d02..076a3f91d7b505ff01097fa7455ea7f5b73d894c`
- **Короткий SHA:** `076a3f91`
- **Merge tip:** 076a3f91 — Merge PR #708 `FND-WRK-10 — доставка событий модулю подключена к очереди` from `pair6/wire-http-delivery`; в диапазоне также #707 `FND-CORE-72 — браузерный вход в ядро`
- **Код в диапазоне:** `apps/worker/src/http-delivery.ts` (трёхсостоянийный `ModuleAddress` + `parseModuleResolution`), `apps/worker/src/outbox-dispatcher.ts` (wire `resolver` ↔ `deliverHttpEvent`, conflict с `deliver`), `apps/worker/src/index.ts` (реэкспорт типа), тесты `http-delivery.test.ts` / `outbox-delivery-wiring.test.ts`; `packages/core/src/index.browser.ts` + `package.json` `"browser"` export + `packages/core/tests/browser-entry.test.ts`. Agents/docs pair/pair6 — вне code-аудита.
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по worker + core browser entry; локальная симуляция `parseModuleResolution` (Object.create + отравление `Object.prototype`); semgrep OSS (`--config=auto`) по трём новым/изменённым исходникам — без находок; vitest в worktree не гонялся (зависимости не ставились) — статический разбор тестов

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — невалидный ответ решателя рвёт весь pass после UPDATE в `sending`, событие зависает

**Суть:** `parseModuleResolution` при голой строке / `{url}` / `null` и т.п. бросает `ValidationError({ field:'resolver', reason:'invalid_resolution' })`. В `dispatchOutboxPass` этот throw ловится **после** успешного `buildOutboxUpdate` → `state: sending` и ставит `fatalError`, прерывая обход. `failDelivery` / `markDelivered` не вызываются. `buildOutboxClaim` по умолчанию берёт только `state = 'pending'` — строки в `sending` следующим тиком не перехватываются. Раньше (до контракта трёх состояний) плохой/пустой ответ решателя превращался в per-event `permanent`/`unknown_module` без abort всего pass.
**Место:** `apps/worker/src/http-delivery.ts` ~144–157, ~169–171; `apps/worker/src/outbox-dispatcher.ts` ~422–438 (UPDATE sending), ~472–478 (`ValidationError` → `fatalError`); `packages/db/src/outbox-queries.ts` ~513 (claim default `pending`). Тесты `apps/worker/tests/outbox-delivery-wiring.test.ts` ~548–637 (кейсы 11–13) проверяют только `isErr` + отсутствие `delivered`, **не** отсутствие `sending` и не reclaim.
**Сценарий отказа:**
1. В батче есть событие; решатель (баг/рассинхрон версии) один раз вернул строку или `{ state:'enabled', url:'…' }`.
2. Pass: claim → UPDATE `sending` → throw → `err(ValidationError)` наружу.
3. Событие остаётся в `sending`; следующие pass с default claim его не видят → доставка молча останавливается до ручного вмешательства / отдельного reclaim.
**Уверенность:** подтверждено (чтение кода + claim SQL + тесты 11–13 не закрывают stuck-`sending`)
**Severity:** средняя

### 2. Низкая — `parseModuleResolution` читает `state`/`address` по цепочке прототипа без own-property

**Суть:** после проверки «это объект» поля берутся деструктуризацией (`const { state, address } = res`) без `Object.hasOwn` / `hasOwnProperty`. Итог:
1. `Object.create({ state:'enabled', address:'http://evil…' })` с пустыми own-полями принимается как enabled.
2. После отравления `Object.prototype` теми же ключами литерал `{}` проходит и отдаёт адрес с прототипа.
**Место:** `apps/worker/src/http-delivery.ts` ~144–155
**Сценарий отказа:** при наличии gadget pollution (или странном прототипе ответа решателя) обход POST’ит на подставной URL от имени воркера (SSRF к «модулю»). Без gadget — только odd-prototype.
**Уверенность:** подтверждено (локальная симуляция mirror-логики: `Object.create(proto)` → enabled evil; `{}` после pollution → enabled polluted; с `hasOwn` на обоих ключах оба кейса закрываются)
**Severity:** низкая (нужен pollution gadget или нестандартный прототип; паттерн того же класса, что в прошлых аудитах у `buildModuleRegistryEvent` / `buildTenantScope`)

### 3. Низкая — снят camelCase fallback у `attempt_count`, у соседних полей оставлен

**Суть:** в том же файле `created_at`/`event_type`/`idempotency_key`/`next_attempt_at`/`last_error_kind` по-прежнему читают snake **или** camel. Для счётчика попыток остался только `attempt_count`; при own-ключе `attemptCount` значение становится `0`. Это меняет backoff/poison-порог незаметно.
**Место:** `apps/worker/src/outbox-dispatcher.ts` ~378–381 (было: `attempt_count` else `attemptCount`; стало: только `attempt_count`); контраст ~383–401, ~440–454
**Сценарий отказа:** драйвер/мок отдаёт camelCase-строку claim → каждый pass считает `attemptCount=0` → событие не доходит до poison по `maxAttempts`, крутится в delayed дольше ожидаемого.
**Уверенность:** подтверждено (diff + чтение текущего кода; продовый claim SQL отдаёт snake_case — риск в основном для альтернативных клиентов/моков)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Денежных путей в code-diff нет. `Number` / `parseFloat` / `toFixed` по суммам отсутствуют. `timeoutMs` / HTTP status / `attempt_count` — не money.

### Изоляция / SQL / RLS / секреты / XSS

- Outbox claim/update по-прежнему через `@krona/db` (`buildOutboxClaim` / `buildOutboxUpdate`) с `tenantId` в WHERE — в этом diff изоляция не ослаблена.
- Конфликт `resolver` + `deliver` → `ValidationError` `conflict`; отсутствие обоих → `invalid_type` — тесты 2 и 7–8.
- `disabled` → `transient` + `module_disabled` (повтор); `not_installed` / нет resolver → `permanent` + `unknown_module` — соответствует комментарию и тестам 6, 9–10.
- Секретов/токенов в code-diff нет. Тело POST — `JSON.stringify(event)` (как раньше). HTML/XSS-поверхностей нет.
- SSRF на адрес модуля — прежняя модель доставки (решатель задаёт base URL); схема URL по-прежнему не валидируется — не регрессия этого мержа отдельно от находки 2.

### Локали / TZ хоста

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ хоста. `FIXED_NOW_MS` / ISO в тестах — фикстуры.

### FND-CORE-72 browser entry

- `package.json` exports `browser` → `./src/index.browser.ts`: Result, domain errors, `slugifyIdentifier` / `uniqueIdentifier` — без ULID/money/crypto/outbox.
- Тесты обходят граф зависимостей от `index.browser.ts` и требуют ноль `node:*` / builtin; контроль: main `index.ts` достигает `node:crypto`. Пути нормализуются через `/` — без зависимости от `path.sep` хоста в ассертах.
- Замечаний по browser-surface нет.

### Регрессии и вакуум

- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `.only` (статический разбор).
- Убраны эвристики резолва по кускам `event_type` (first segment / `ru.krona.*`) — теперь один вызов `findModuleId ?? event_type`. При явном `moduleId` в options (как в wiring-тестах) поведение стабильно; без `moduleId` решатель должен сам понимать полный `event_type`. Отдельной находкой не поднимаю: контракт трёх состояний как раз требует явного ответа, а не «угадывания» адреса.
- **Вакуум вокруг находки 1:** кейсы 11–13 зелёные при UPDATE в `sending` без reclaim — см. среднюю находку.
- Пустые `catch` у cancel body — прежние, не глотают ошибки доставки.

