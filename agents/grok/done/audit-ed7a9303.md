# Post-merge audit — grok — ed7a9303

- **Аналитик:** grok
- **Диапазон:** `a6f80fcfb9716632a1b66d8f507075d4507762cc..ed7a9303f730a8a4259b4bbf0b21f690c9e85317`
- **Короткий SHA:** `ed7a9303`
- **Merge tip:** ed7a9303 — Merge PR #718 `FND-API-78 — базовый набор справочников при заведении организации` (acc-api78b → main)
- **Объём diff (apps/ + packages/):** `apps/api/src/base-directories.ts` (new), `apps/api/src/db/bootstrap-cli.ts`, `apps/api/src/db/bootstrap-run.ts`, `apps/api/src/db/seed-directories-cli.ts` (new), `apps/api/src/entity-types.ts`, `apps/api/src/index.ts`, `apps/api/src/server.ts`, `apps/api/tests/base-directories.test.ts` (new, ~1144 lines); docs pair done/review
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по код-фиче FND-API-78; чтение `transaction.ts` / `modules.ts` (requireTenantOwner) / wiring `createApiServer`; сверка типов money со спекой задания в `agents/pair/done/FND-API-78-seed-base-directories.md` (спека задачи, не audit-отчёт чужого аналитика); локальный vitest по диффу не гонялся — выводы по статике и контракту тестов

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. Средняя — путь SqlPool / CLI сидит справочники без транзакции

**Суть:** ветка `seedBaseDirectories(pool)` берёт соединение через `pool.connect()`, зовёт `doSeedBaseDirectories` и `release()`, но **не** делает `BEGIN`/`COMMIT`/`ROLLBACK`. Имя локали `transactionClient` вводит в заблуждение: это просто клиент пула. CLI `runSeedBaseDirectoriesCli` всегда идёт этим путём. При обрыве на середине (14 entity_types + ~49 field_definitions) арендатор остаётся с частичным набором. Повторный заход идемпотентен (`ON CONFLICT DO NOTHING`) и дозасеет дыры, но атомарности «всё или ничего» на ops-пути нет. HTTP (`EntityTypesService` → `ApplicationTransaction.execute`) и bootstrap (`BEGIN` вокруг plan + seed) атомарны — дыра именно в pool/CLI.
**Место:** `apps/api/src/base-directories.ts:307-318` (pool-ветка без BEGIN); `:351` (`runSeedBaseDirectoriesCli` → `seedBaseDirectories(pool, …)`); контраст: `apps/api/src/transaction.ts:27-39` (настоящий BEGIN/COMMIT); `apps/api/src/db/bootstrap-run.ts:83-94` (seed внутри BEGIN). Тест `works when called with SqlPool` (`apps/api/tests/base-directories.test.ts` ~913–919) проверяет только counts, не факт `BEGIN`.
**Сценарий отказа:** ops запускает `seed-directories-cli` на уже существующем арендаторе; падение сети/уникальный конфликт/OOM после части INSERT → в БД 5 из 14 справочников; мониторинг по `entityTypesCount` из ответа CLI врёт (см. находку 3), повторный запуск чинит, но окно partial-state остаётся.
**Уверенность:** подтверждено (код + отсутствие assert на BEGIN в pool-тесте)
**Severity:** средняя

### 2. Средняя — HTTP `POST /entity-types/seed` при отсутствии метода отвечает 200 с пустым «успехом»

**Суть:** тип `entityTypesService` делает `seedBaseDirectories` опциональным (`Partial<Pick<…>>`). Если сервис передан без метода (мок, урезанный wiring), хендлер не отдаёт 503, а возвращает `200` с `{ entityTypesCount: 0, fieldsCount: 0, entityTypes: [] }` — тот же статус, что и у реального успеха. Владелец арендатора видит «ок», справочники не созданы. Боевой `createApiServer` с полным `EntityTypesService` метод имеет; дыра — в контракте хендлера и в вакууме тестов (в `server.test.ts` маршрута `/entity-types/seed` нет вовсе).
**Место:** `apps/api/src/server.ts:158` (Partial); `:1694-1707` (fallback на нули + 200); отсутствие кейсов в `apps/api/tests/server.test.ts` и `base-directories.test.ts` на HTTP-слой.
**Сценарий отказа:** тестовый/кастомный сервер с `entityTypesService: { list, create, get }` без seed; владелец жмёт «засеять базовые справочники» → 200 и нули → UI показывает успех, номенклатуры нет.
**Уверенность:** подтверждено (код хендлера + отсутствие HTTP-тестов)
**Severity:** средняя

### 3. Низкая — `fieldsCount` / `entityTypesCount` считают спецификацию, а не фактически вставленные строки

**Суть:** после цикла всегда `totalFieldsCount += dir.fields.length` и в результат попадает длина каталога, даже когда все INSERT сработали как `ON CONFLICT DO NOTHING` (повторный seed) или когда часть полей уже была. Идемпотентный тест проверяет размер maps в моке, но **не** требует, чтобы `result2.fieldsCount` отражал ноль новых вставок. Клиент/CLI JSON `directories_seeded` с полными счётчиками на повторном прогоне выглядит как «только что создали 14/49», хотя ничего не писали.
**Место:** `apps/api/src/base-directories.ts:280` (+ push seededEntities всегда); `apps/api/tests/base-directories.test.ts` ~937–956 (второй вызов: `expect(result2).toBeDefined()` без точных counts вставок).
**Сценарий отказа:** алерт/дашборд по логу CLI считает повторные прогоны как новые сиды; оператор не отличает no-op от реального заполнения.
**Уверенность:** подтверждено
**Severity:** низкая

### 4. Низкая — новый публичный маршрут без записи в OpenAPI

**Суть:** в диапазоне добавлен аутентифицированный `POST /entity-types/seed`, но `api/openapi.yaml` в диффе не менялся (по `rg` в файле нет поверхности `/entity-types` вообще — дрейф шире, но этот мерж добавляет ещё один недокументированный контракт). Контракт ответа (`data.entityTypesCount` / `fieldsCount` / `entityTypes[]`) живёт только в коде и тестах модуля.
**Место:** `apps/api/src/server.ts:1694-1707`; `api/openapi.yaml` — без изменений в диапазоне.
**Сценарий отказа:** клиент/SDK по OpenAPI не знает про seed; ручные интеграции копируют форму ответа наугад; регресс формы тела не ловится контракт-гейтом.
**Уверенность:** подтверждено (stat диффа + отсутствие пути в yaml)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В спеке каталога денежные/размерные поля (`цена`, `комиссия`, `размер` скидки, `размер` налоговой ставки) типизированы как `money` (или integer для порядков/точности) — без `number` / `parseFloat` / `toFixed` на пути сида. Значений money в этом диффе нет (только метаданные field_type); арифметики нет. Согласовано с текстом задания FND-API-78 (money = целые минорные). Семантический спор «налоговая ставка vs money» закрыт постановкой задачи — не дефект этого мержа.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Сид всегда пишет `tenant_id` параметром; перед INSERT — `set_config('app.tenant_id', $1, true)`.
- HTTP: маршрут внутри `authenticated` + `requireTenantOwner` (404 через `NotFoundError` для не-владельца) + повторная проверка в `EntityTypesService.seedBaseDirectories`.
- SQL параметризован; строковой сборки из ввода пользователя нет (каталог константный; `tenantId` из env/контекста).
- Секретов в диффе нет; CLI логирует JSON без пароля (нужны `DATABASE_URL` / `TENANT_ID` из env).
- XSS/HTML-поверхностей нет (JSON API). Имена справочников — русские литералы в БД (данные продукта по заданию), не UI-locale ключи — к требованию парных ru/en UI-строк не относится.

### Локали / хост

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ хоста. `slugifyIdentifier` на кириллических label/name — через `@krona/core` (существующий контракт).

### Регрессии и вакуум

- В `base-directories.test.ts` нет `skip` / `it.fails` / `todo` / `xit` / `describe.skip` / `.only` (статический разбор).
- Идемпотентность и сохранение переименованных владельцем типов покрыты мок-БД.
- Вакуум: pool-тест не проверяет транзакцию (находка 1); HTTP-маршрут seed не покрыт (находка 2); повторный seed не проверяет смысл счётчиков (находка 3).
- `bootstrap-cli` включает `seedDirectories: true` внутри уже открытого BEGIN — атомарно с планом bootstrap.
- Локальный прогон vitest в worktree для этого тика не выполнялся; опираться на гейт мержа / статический разбор.

### Docs в диапазоне (вторично)

- `agents/pair/done/FND-API-78-seed-base-directories.md` + review-finding — отчёт пары/ревьюера по задаче, не независимый audit панели.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-ed7a9303` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-ed7a9303.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) В pool-ветке `seedBaseDirectories`: BEGIN/COMMIT/ROLLBACK как в `ApplicationTransaction` (или всегда требовать уже открытый client/tx). (2) Убрать silent-200: без метода → 503; обязательный Pick; HTTP-тесты owner/401/200. (3) Счётчики = число реально вставленных строк (rowCount) или явные `inserted*` поля. (4) Добавить `POST /entity-types/seed` в OpenAPI. |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 2            | 0          |
| низкая     | 2            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
