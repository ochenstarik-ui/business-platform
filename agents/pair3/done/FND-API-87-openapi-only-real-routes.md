# FND-API-87 — в описании API только то, что сервер отвечает

Полоса: pair-3. Пакет: `apps/api` и файл `api/openapi.yaml`. Ветка: `pair3/openapi-only-real-routes`.

**Границы этой задачи:** кодеру разрешено править `api/openapi.yaml` и создать
`api/openapi-planned.yaml` — это не `src/**`, но другого владельца у описания нет. Код сервера
в этой задаче не меняется.

## Что случилось

Пункт плана У-11, шаг 1. В `api/openapi.yaml` описано 25 путей. Сервер (`apps/api/src/server.ts`,
корни — `BUILTIN_ROUTE_ROOTS` в `apps/api/src/caddy.ts`) отвечает только на три из них по корню:
`/companies`, `/contacts`, `/orders`. Из остальных двадцати двух восемнадцать не обслуживает
никто — ни сервер, ни модуль, проверено поиском по main:

`/accounts`, `/audit-log`, `/deals`, `/deals/{dealId}/transition`, `/goods-receipts`,
`/import-jobs`, `/import-jobs/{importJobId}`, `/payments`, `/products`, `/reports/cash-flow`,
`/returns`, `/shipments`, `/stock-balances`, `/stock-ledger`, `/tasks`, `/tenants`, `/users`,
`/warehouses`.

(Ещё четыре — `/contacts/{contactId}`, `/orders/{orderId}`, `/orders/{orderId}/cancel`,
`/orders/{orderId}/confirm` — корень есть, но есть ли обработчик, надо проверить по
`server.ts`.)

Клиент, читающий описание, строит запросы к несуществующим адресам. При этом описание — не
мусор: это проект будущих модулей (куча А). Удалять нельзя, выдавать за действительность —
тоже.

## Что сделать

1. Каждый путь из `api/openapi.yaml` разметить: сервер отвечает (назвать строку обработчика в
   `server.ts`) или нет.
2. Пути, на которые сервер не отвечает, вместе с их схемами, которыми больше никто не
   пользуется, перенести в новый `api/openapi-planned.yaml` с пометкой в `info.description`:
   «Проект. Этих маршрутов в сервере нет».
3. В `api/openapi.yaml` оставить только пути с обработчиком.
4. Оба файла проходят `redocly lint`.
5. Описывать маршруты, которых в спецификации нет (сессии, приглашения, участники, модули и
   др.), — **не в этой задаче**, это шаг 2 пункта У-11.
6. Адрес сервера в `servers` (`/api/v1`) — тоже не трогать в этой задаче; расхождение записать
   в отчёт.

## Критерий (для тестировщика)

- К1. Каждый путь в `api/openapi.yaml` начинается с одного из `BUILTIN_ROUTE_ROOTS`
  (`apps/api/src/caddy.ts`). Проверка читает оба файла и падает, если путь без корня появится.
- К2. Для каждого пути `api/openapi.yaml` в `apps/api/src/server.ts` есть обработчик —
  проверка называет путь без обработчика.
- К3. Ни один путь не потерян: объединение путей двух файлов равно 25 путям main.
- К4. `api/openapi-planned.yaml` в `info.description` говорит, что это проект.
- К5. `redocly lint` проходит для обоих файлов; весь прогон зелёный, eslint чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. Размечены все 25 маршрутов из `api/openapi.yaml` (main):
   - **Отвечают в `apps/api/src/server.ts` (7 путей):**
     * `/contacts` — `server.ts:1919` (GET `server.ts:1924`, POST `server.ts:1936`)
     * `/contacts/{contactId}` — `server.ts:1943-1944` (GET `server.ts:1950`, PATCH `server.ts:1954`, DELETE `server.ts:1960`)
     * `/companies` — `server.ts:1968` (GET `server.ts:1973`, POST `server.ts:1985`)
     * `/orders` — `server.ts:1139` (GET `server.ts:1144`, POST `server.ts:1156`)
     * `/orders/{orderId}` — `server.ts:1185-1186` (GET `server.ts:1186`)
     * `/orders/{orderId}/confirm` — `server.ts:1163-1164` (POST:1164, command `confirm`)
     * `/orders/{orderId}/cancel` — `server.ts:1163-1164` (POST:1164, command `cancel`)
   - **Не отвечают в сервере (18 путей):**
     * `/tenants`, `/users`, `/audit-log`, `/deals`, `/deals/{dealId}/transition`, `/tasks`, `/products`, `/warehouses`, `/stock-balances`, `/stock-ledger`, `/goods-receipts`, `/shipments`, `/returns`, `/accounts`, `/payments`, `/reports/cash-flow`, `/import-jobs`, `/import-jobs/{importJobId}`.
2. Маршруты, на которые сервер не отвечает, вместе со схемами и параметрами, которыми больше никто не пользуется, перенесены в новый `api/openapi-planned.yaml`.
3. В `api/openapi-planned.yaml` в `info.description` добавлена пометка: «Проект. Этих маршрутов в сервере нет».
4. В `api/openapi.yaml` оставлены только 7 маршрутов с реальными обработчиками и только необходимые им схемы и параметры.
5. Выполнена оркестрация двумя моделями: черновик реализации — Flash (high), проверка и ревью краевых случаев/инвариантов — Gemini Pro (high).
6. Проверки:
   - К1: Все 7 путей в `api/openapi.yaml` начинаются с `BUILTIN_ROUTE_ROOTS` (`/contacts`, `/companies`, `/orders`).
   - К2: Для всех 7 путей есть обработчики в `apps/api/src/server.ts`.
   - К3: Объединение путей двух файлов равно 25 путям main (7 + 18 = 25).
   - К4: В `api/openapi-planned.yaml` описание явно содержит «Проект. Этих маршрутов в сервере нет».
   - К5: `npx redocly lint api/openapi.yaml api/openapi-planned.yaml` проходит успешно (0 ошибок, 0 предупреждений).
   - Локальный прогон `npm test` — 313 passed, 0 failures; `npm run lint` и `npm run typecheck` — 0 ошибок.

### Ветка
`pair3/openapi-only-real-routes`

### Что спорно / расхождения
- В `servers` оставлен адрес `https://{host}/api/v1` согласно п. 6 задания, несмотря на то, что `server.ts` фактически обслуживает маршруты `/contacts`, `/orders`, `/companies` от корня `/`, а префикс `/api/v1` присутствует в `BUILTIN_ROUTE_ROOTS` для обратной совместимости.
- Маршруты, реализованные в сервере (`server.ts`), но изначально отсутствующие в `openapi.yaml` (`/sessions`, `/invites`, `/members`, `/roles`, `/modules`, `/mfa`), в данную задачу не включались согласно п. 5 задания (шаг 2 пункта У-11).

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/openapi-only-real-routes`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 314 passed | 1 skipped, 13625 passed, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Проверки критериев задания (`apps/api/tests/openapi-real-routes.test.ts`):**
  - **К1:** Проверено чтением обоих файлов (`api/openapi.yaml` и `apps/api/src/caddy.ts`), что все 7 путей в `api/openapi.yaml` начинаются с корней из `BUILTIN_ROUTE_ROOTS` (`/companies`, `/contacts`, `/orders`). Добавлена мутационная проверка, доказывающая, что появление пути без корня роняет проверку и называет этот путь.
  - **К2:** Статически и в рантайме доказано наличие обработчиков в `apps/api/src/server.ts` для всех 7 путей `api/openapi.yaml`. Рантайм-прогон на реальном экземпляре `createApiServer` подтверждает, что запросы ко всем 7 путям маршрутизируются к обработчикам и не возвращают fallback router 404 `not_found`. В противовес этому пути из `openapi-planned.yaml` возвращают router 404 `not_found`. Добавлена мутационная проверка.
  - **К3:** Проверено объединение путей: 7 путей в `api/openapi.yaml` + 18 путей в `api/openapi-planned.yaml` дают ровно 25 уникальных путей (пересечение пустое, совпадение с путями main полное). Добавлена мутационная проверка на потерю пути.
  - **К4:** Проверено, что `api/openapi-planned.yaml` в `info.description` явно содержит указание: «Проект. Этих маршрутов в сервере нет». Добавлена мутационная проверка на отсутствие пометки проекта.
  - **К5:** Проверена валидация Redocly: как in-process через `@redocly/openapi-core` (0 ошибок и предупреждений), так и через запуск CLI `@redocly/cli` (с объявленным бюджетом 45s по правилу 6). Добавлена мутационная проверка чувствительности к ошибкам схемы.
- **Ролевая дисциплина и окружение:**
  - Тестировщик изменял только файлы проверок (`apps/api/tests/openapi-real-routes.test.ts`) и документацию в `agents/pair3/`. Файлы реализации (`src/**`, `api/**`) не просматривались и не изменялись.
  - Соблюдено правило 5: единая функция нормализации путей `toPosix` на файл.
  - Соблюдено правило 6: быстрые изолированные тесты; объявлен бюджет 45s для CLI-проверки Redocly.
- **Вердикт:**
  - Все критерии К1–К5 выполнены, гейт полностью зелёный (0 фейлов). Задача перенесена в `agents/pair3/done/`.


