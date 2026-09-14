# Post-merge audit — grok — f62f5ce9

- **Аналитик:** grok
- **Диапазон:** `3b582fac9990d4603b3159efcd88aca37befa529..f62f5ce91844f8ec5e11cf7a6b63d7d98210780e`
- **Короткий SHA:** `f62f5ce9`
- **Merge tip:** f62f5ce — Merge PR #329 `chore(agents): дополнение к FND-API-22 и задача FND-CORE-12` (`dispatch/round11`); в диапазоне также #324 FND-DB-14 keyset, #327 FND-CORE-11 tests, архивы аудитов
- **Объём diff (apps/ + packages/):** `packages/db/src/{scoped-select,count-query}.ts` + `packages/db/tests/{scoped-select,count-query}.test.ts`; `packages/core/tests/{audit-trail,identity-matching,inventory,money-parse,money-rounding,outbox,time-scheduling}.test.ts`; agents docs/inbox/done (вне code-фокуса)
- **Дата:** 2026-09-14 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; чтение `scoped-select.ts`, `count-query.ts`, `keyset-where.ts`; сверка новых FND-DB-14 / FND-CORE-11 тестов; статический поиск `skip`/`it.fails`/секретов/float на money. Локальный `vitest` в worktree не гонялся (нет `node_modules`) — выводы по diff и статике.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата. Inbox-задачи (FND-DB-15 и др.) читались лишь после фиксации находок по коду, для сверки handoff.

## Находки

### 1. Низкая — четыре способа объявить unique last key + полиморфный `after`, массив колонок не влияет на SQL

**Суть:** В `ScopedSelectSpec` уникальность последнего ключа `orderBy` принимается четырьмя ор-связанными полями: `uniqueKey`, `uniqueColumn`, `isLastKeyUnique`, `uniqueColumns`. Любое из них «спасает» отказ `last_key_not_unique`. Параметр `after` типизирован как `boolean | string | readonly string[]`: строковый токен в SQL не попадает (только включает режим — значения через плейсхолдеры, это хорошо против инъекций), но **массив колонок проверяется по `allowedColumns` и далее игнорируется** — курсор всегда строится из полей `orderBy`. Вызывающий может решить, что `after: ['created_at']` задаёт ключ, а получит совсем другой состав из `orderBy`. Тесты закрепляют все четыре unique-* и string token; mismatch array vs orderBy не проверяется. Вызывающих в `apps/`/`packages/` (кроме тестов) по постановке FND-DB-15 ещё нет — окно для схлопывания API ещё открыто; задача FND-DB-15 уже в inbox pair2.
**Место:** `packages/db/src/scoped-select.ts` ~24–62 (поля spec), ~111, ~191–197 (валидация массива after), ~220–229 (OR unique-*), ~260 (`cursorColumns = orderBy.map(...)`); тесты `packages/db/tests/scoped-select.test.ts` (блок FND-DB-14 unique / string token).
**Сценарий отказа:** интегратор передаёт `after: ['name']` при `orderBy: [{field:'id'}]` + unique на id → ok с курсором по `id`; или ставит `isLastKeyUnique: true` при неуникальном last key → тихие пропуски/дубли страниц. Через неделю после появления callers смена сигнатуры станет ломающей.
**Уверенность:** подтверждено (код + тесты; согласуется с уже выписанной FND-DB-15)
**Severity:** низкая

### 2. Низкая — `isCursor` включает режим на «странных» truthy-через-строгое-сравнение значениях

**Суть:** `isCursor = s.after !== undefined && s.after !== false && s.after !== null` — строгое сравнение. Из-за этого `after: ""`, `after: 0`, `after: []` тоже включают cursor-режим (пустая строка и `0` не равны `false` при `!==`). Дальше требуются `orderBy` и unique-объявление; SQL токен/число не интерполирует. Риск не в инъекции, а в неожиданном API: опечатка/десериализация JSON (`after: 0` / `""`) уводит путь в keyset вместо offset.
**Место:** `packages/db/src/scoped-select.ts` ~111–114.
**Сценарий отказа:** клиент/обёртка шлёт `after: ""` или `0` вместе с `offset` → `conflicts_with_offset`; без offset — неожиданный keyset SQL и другой `parameterOrder`.
**Уверенность:** подтверждено (логика `!==`)
**Severity:** низкая

### 3. Низкая (подозрение) — NULL в составном keyset-кортеже PostgreSQL

**Суть:** Многоколоночный курсор `(a, b) > ($n, $n+1)` / `<` корректен при NOT NULL и одинаковом направлении (это покрыто тестами). В SQL row-comparison с NULL даёт UNKNOWN → строки с NULL в ключах могут выпадать из страниц. Diff не задаёт `NULLS FIRST/LAST` и не документирует контракт для nullable sort keys. Если callers начнут keyset по `created_at` без NOT NULL — тихие пропуски.
**Место:** `packages/db/src/scoped-select.ts` ~268–282 (tuple branch); нет тестов на NULL.
**Сценарий отказа:** `orderBy: created_at, id`, часть строк с `created_at IS NULL` → нестабильная/неполная выдача при page walk.
**Уверенность:** подозрение (стандартное поведение PG; в diff нет явного контракта)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- FND-CORE-11: `money-parse` / `money-rounding` / `inventory` закрепляют `bigint` / rational; `Number(huge)` только как контраст «float потерял бы центы», не как путь расчёта. `roundMoney` / `validateRational` / `parseCurrencyCode` — негативы с точным `field`/`reason`, кейс выше `MAX_SAFE_INTEGER`.
- Diff `packages/db` не трогает money.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Tenant scope остаётся `$1` + `deleted_at IS NULL` (если не `includeDeleted`); cursor-плейсхолдеры идут после `whereEquals`; `parameterOrder` расширен колонками курсора — инвариант покрыт exact SQL-строками в тестах.
- Колонки по-прежнему через `allowedColumns` + `quoteIdentifier` / `buildKeysetWhere`; значений курсора в текст SQL нет.
- `count-query`: ужесточение `allowedColumns` (пустой/не-string → `invalid_type`), ранняя проверка `whereEquals` на whitelist/дубликаты, маппинг `field_not_allowed` → `column_not_allowed` на `whereEquals` — реальные дефекты закрыты; assert-хелперы тестов сужены с «field ∈ список» до точного совпадения (меньше вакуума).
- Секретов/credentials в diff нет. XSS/HTML поверхностей нет.

### Локали / хост

- `sortAuditEvents` / `compareLocalDate` тесты явно требуют порядок через `<`/`>`, не `localeCompare`; стабильность при равных ключах проверена.
- `time-scheduling` FND-CORE-11 блок на `workIntervalOnDate` / intervals / `localDatesEqual` — через core zoned API, без `toLocale*` / `getTimezoneOffset` в новых кейсах.
- UI ru/en ключей diff не добавляет.

### Регрессии и вакуум

- В изменённых тест-файлах нет `skip` / `it.fails` / `todo` / `xit` / `.only` (статический поиск).
- FND-DB-14: позитивы с полной строкой SQL + `parameterOrder`; негативы exact field/reason; conflict after+offset (в т.ч. offset 0); mixed directions; last_key_not_unique по умолчанию.
- FND-CORE-11: все 15 целевых экспортов из done-отчёта имеют именованные describe; негативы парсеров через `JSON.parse` для `__proto__` где требовалось.
- Локальный прогон тестов в этом worktree не выполнен; опора на гейт мержа и статический разбор.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-f62f5ce9` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-f62f5ce9.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) FND-DB-15 уже в inbox — схлопнуть unique-* и форму `after` (закрывает находки 1–2). (2) При появлении callers: документировать/запретить nullable keyset keys или явный NULLS-контракт (находка 3). |
| Высокие / средние | нет |
| Низкие подтверждённые | 2 |
| Низкие подозрения | 1 |

