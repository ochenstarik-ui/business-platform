# Post-merge audit — grok — 3b582fac

- **Аналитик:** grok
- **Диапазон:** `5aa7d2ff5a4bbd6075d355c15792fb514466529f..3b582fac9990d4603b3159efcd88aca37befa529`
- **Короткий SHA:** `3b582fac`
- **Merge tip:** 3b582fa — Merge PR #323 `feat(core): Result в постраничности и адаптация вызывающих (FND-CORE-8)` (`pair/paging-result`)
- **Объём diff (apps/ + packages/):** `packages/core/src/paging.ts` + `packages/core/tests/{paging,access-paging}.test.ts`; `apps/api/src/{companies,contacts,dashboard,history,orders}.ts` + соответствующие `apps/api/tests/*.test.ts`; docs/задачи pair по FND-CORE-8 (вне code-фокуса)
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `paging.ts`, unwrap-хелперов и `sendAuthenticatedError` в `server.ts`; сверка парсеров `positiveLimit`; статический поиск `skip`/`it.fails`/секретов. Локальный `vitest` в worktree не гонялся (нет `node_modules`) — выводы по diff и статике.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Средняя — unwrap Result → `Error('paging_failed')` ломает маппинг ValidationError → 422

**Суть:** После перевода `encodeCursor` / `buildPage` на `Result`, вызывающие в API добавляют локальные `unwrapPage` / `unwrapCursor`, которые при `!ok` пишут `field`/`reason` в `console.error` и **бросают обычный `Error('paging_failed')`**, а не исходный `ValidationError`. В `sendAuthenticatedError` обычный `Error` уходит в `500 { status: 'internal_error' }`, тогда как раньше `buildPage`/`encodeCursor`/`assertUlid` кидали `ValidationError` → `422` с `details`. Парсеры HTTP (`positiveLimit`) по-прежнему отсекают плохой `limit` до сервиса (422), поэтому по публичному query это в основном недостижимо; реальный сдвиг — пути «битый id из getId / строки БД» и прямой вызов сервиса. Новые тесты **закрепляют** opaque `Error` и отсутствие утечки `invalid_limit` в `message` — то есть регресс контракта статуса осознанно залит вместе с фичей.
**Место:** `apps/api/src/companies.ts` ~253–270; `contacts.ts` ~309–326; `dashboard.ts` ~343–360; `orders.ts` ~487–504; `history.ts` ~89–106 и ~191 (`unwrapCursor`); `apps/api/src/server.ts` ~275–287 (`ValidationError` → 422, иначе 500); тесты `apps/api/tests/{companies,contacts,dashboard,history,orders}.test.ts` («throws on buildPage/encodeCursor failure…»).
**Сценарий отказа:** `getId` / `assertUlid` на элементе страницы или `encodeCursor` на невалидном id из БД → раньше клиент видел `422 VALIDATION_ERROR` с `{field,reason}`; теперь `500 internal_error`. Мониторинг и клиентская обработка validation-ошибок на list/history расходятся с остальным API. Прямой `service.list({ limit: -1 })` (обход парсера) тоже даёт 500 вместо 422.
**Уверенность:** подтверждено (код unwrap + server mapping + тесты, фиксирующие `instanceof Error` / `message === 'paging_failed'`)
**Severity:** средняя

### 2. Низкая — `history`: `last.id as Ulid` вместо `assertUlid` перед encode

**Суть:** Было `encodeCursor(assertUlid(last.id), secret)` (throw `ValidationError` на мусоре). Стало `unwrapCursor(encodeCursor(last.id as Ulid, this.cursorSecret))`: compile-time cast снимает проверку типа; runtime остаётся только `isUlid` внутри `encodeCursor`, а ошибка снова проходит через unwrap → `Error` → 500 (см. находку 1). Явная валидация границы «строка из SQL → Ulid» ослаблена до trust-DB + Result.
**Место:** `apps/api/src/history.ts` ~191 (было ~assertUlid в том же месте на FROM).
**Сценарий отказа:** повреждённый/не-ULID `id` в выборке audit events при `hasMore` → 500 вместо 422; стек/причина для клиента неразличимы от прочих internal_error.
**Уверенность:** подтверждено (diff history + encodeCursor)
**Severity:** низкая

### 3. Низкая — пять копий unwrapPage / drift + вакуум на ожидаемом opaque Error

**Суть:** Одинаковый `unwrapPage` скопирован в companies/contacts/dashboard/orders (+ `unwrapCursor` в history). Любая правка маппинга (вернуть `ValidationError`, единый helper, structured log) потребует пяти правок. Тесты на failure path проверяют только `Error` + отсутствие подстрок в `message`, не статус HTTP и не то, что Result.error не теряется — вакуум относительно желаемого контракта FND-CORE-8 на границе HTTP.
**Место:** перечисленные `unwrap*` в `apps/api/src/*.ts`; негативы FND-CORE-8 в `apps/api/tests/*.test.ts`.
**Сценарий отказа:** один файл чинят на rethrow `ValidationError`, остальные остаются на 500; или наоборот — «починка» теряется при копипасте.
**Уверенность:** подтверждено (статический разбор)
**Severity:** низкая

### 4. Низкая (подозрение) — harness orders: любой `FROM orders` отдаёт storedOrder

**Суть:** В `orders.test.ts` условие `FROM orders && WHERE id = $1` расширено до любого `FROM orders`. List/агрегатные SQL, которые раньше падали в пустой fallback, теперь получают одну stored-строку. Нужно для list с данными, но ослабляет изоляцию get-by-id vs list: неверный list-SQL всё ещё может «случайно» вернуть строку и зелёный paging-path.
**Место:** `apps/api/tests/orders.test.ts` ~160–168 (было с `WHERE id = $1`).
**Сценарий отказа:** регресс в list SQL (другой WHERE/JOIN) остаётся зелёным, пока в harness лежит один storedOrder подходящей формы.
**Уверенность:** подозрение (нужен прогон/инвентарь list-тестов; новый FND-CORE-8 кейс с `limit: -1` до rows не доходит)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- Diff не вводит `parseFloat` / `toFixed` / `Number(...)` на money-путях. Dashboard по-прежнему мапит `*_revenue_minor` / `total_amount` через `amount()` → `bigint` → `moneyTransport` / `toTransport`; series/summary не трогались по арифметике, только обёртка `unwrapPage` вокруг `buildPage` для branches/recent_orders.
- Orders list: `buildPage` по rows без изменения money mapping строк заказа.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- SQL list/dashboard/history в этом диапазоне не переписывался (только Result-обёртки). Cursor secret по-прежнему снаружи; HMAC + `timingSafeEqual` в `decodeCursor` без ослабления. Секретов/credentials в diff нет. HTML/XSS-поверхностей нет (JSON API). Tenant-скоуп сервисов не снимался.

### Курсоры / Result (ядро)

- `encodeCursor` / `buildPage` → `Result`; `decodeCursor` уже был Result — callers по-прежнему `throw decoded.error` (`ValidationError`) на forged → 422. Усиления: `typeof id !== 'string'` / `typeof limit !== 'number'`; `getId` в try/catch с пробросом `ValidationError` и маппингом прочего в `invalid_ulid`. `limit === 0` поведение сохранено (`ok` empty page). Новые `packages/core/tests/paging.test.ts` покрывают негативы limit/NaN/Infinity/string и encode/decode — без `skip`/`fails`.

### Локали / хост

- Diff не добавляет UI-строк / ключей ru|en. `localeCompare` в history sort полей — **вне** этого diff (pre-existing). Зависимости от TZ хоста не добавлены.

### Регрессии и вакуум

- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `.only` (статический поиск).
- Адаптация положительных тестов под `encodeCursor(...).ok` / `.value` корректна.
- Негативы API FND-CORE-8 полезны против утечки details в `Error.message`, но фиксируют 500-path — см. находки 1 и 3.
- Локальный прогон тестов в этом worktree не выполнен; опора на гейт мержа и статический разбор.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-3b582fac` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-3b582fac.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) unwrap: rethrow `pageResult.error` / `cursorResult.error` (`ValidationError`) или единый helper, чтобы `sendAuthenticatedError` снова давал 422 на validation paging; оставить opaque log без утечки в тело. (2) history: вернуть `assertUlid(last.id)` (или эквивалент) до encode. (3) вынести один `unwrapPage`/`unwrapCursor`. (4) сузить orders harness matcher или явно развести list vs get SQL. |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 0          |
| низкая     | 2            | 1          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
