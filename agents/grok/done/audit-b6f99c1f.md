# Post-merge audit — grok — b6f99c1f

- **Аналитик:** grok
- **Диапазон:** `401c0288c3201e9a8904df6cb5a61c3e9ada1820..b6f99c1f00f0d82233b3a84f6895a3dda07f8c22`
- **Короткий SHA:** `b6f99c1f`
- **Merge tip:** b6f99c1 — Merge PR #392 `fix(deploy): статика админки внутри образа Caddy… (FND-API-34)`; в диапазоне также FND-API-35 (`MODULES_CONFIG`/`MODULES_FILE`), FND-API-36 (sync Caddy/`isBuiltinRoute`), диспетчи FND-API-37 / FND-DB-18
- **Объём diff (apps/):** `apps/admin/vite.config.ts`; `apps/api/Dockerfile`, `docker-compose.yml`, `.env.example`; `apps/api/src/module-host-env.ts`, `index.ts`; `apps/api/tests/module-host-env.test.ts`, `serve-admin.test.ts`
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` по код-фичам; чтение `module-host-env.ts`, `Caddyfile`, `isBuiltinRoute` в `server.ts`, compose/Dockerfile; чужие audit-отчёты (`agy-analitiks`/`codex`) до выводов не читались. Локальный vitest/node_modules в worktree не гонялся — выводы по diff и статике.

## Находки

### 1. Низкая — sync-тест FND-API-36 не видит новые builtin вне закрытого списка кандидатов

**Суть:** тесты «Caddy `@api` ↔ `isBuiltinRoute`» строят probe-roots как объединение жёсткого `CANDIDATE_ROOTS` и корней из текущего Caddyfile, затем фильтруют тем, что `isBuiltinRoute` уже знает. Новый builtin, добавленный только в `isBuiltinRoute` и **не** попавший ни в `CANDIDATE_ROOTS`, ни в Caddy, не попадает в `collectBuiltinRoots` — первый тест «каждый builtin покрыт Caddy» его не увидит. Второй тест ловит только лишнее в Caddy, не дыру «есть в коде, нет в Caddy». Для текущего набора путей Caddy и `isBuiltinRoute` совпадают; риск — в следующем изменении маршрутов.
**Место:** `apps/api/tests/serve-admin.test.ts` ~468–545 (`CANDIDATE_ROOTS`, `collectProbeRoots` / `collectBuiltinRoots`); `apps/api/src/server.ts` ~325–349 (`isBuiltinRoute`).
**Сценарий отказа:** добавляют `/webhooks` (или аналог) в `isBuiltinRoute`, забывают Caddy и список кандидатов — гейт зелёный, а в compose трафик уходит в SPA `try_files` вместо API.
**Уверенность:** подтверждено (логика теста по коду)
**Severity:** низкая

### 2. Низкая — docker-проверка Caddy глотает ошибку `git apply` рабочего дерева

**Суть:** интеграционный кейс FND-API-34 архивирует `HEAD`, затем в `catch` без проверки игнорит сбой применения `git diff HEAD` в tmp-дерево. Если apply не удался, дальше собирается образ **без** незакоммиченных правок worktree — в CI на чистом дереве это обычно ок, локально/в грязном дереве тест может зеленеть на не том содержимом `/srv`.
**Место:** `apps/api/tests/serve-admin.test.ts` ~414–440 (`catch { // Ignore diff apply errors }`).
**Сценарий отказа:** разработчик правит Dockerfile/vite локально, apply падает молча, `docker build` идёт по чистому archive — ложное «нет `.map`» / ложный `index.html` относительно ожидаемого локального diff.
**Уверенность:** подозрение (нужен сбой apply, чтобы проявиться; на чистом CI редко)
**Severity:** низкая

### 3. Info — compose по-прежнему bind-mount’ит `Caddyfile` поверх образа

**Суть:** FND-API-34 убрал залипающий том `admin-static` и кладёт статику в stage `caddy`, но сервис `caddy` всё ещё монтирует `./Caddyfile:/etc/caddy/Caddyfile:ro`, перекрывая `COPY` из Dockerfile. Статика теперь из образа (цель задачи закрыта); «источник истины» для маршрутов в compose остаётся файл на хосте. Это скорее осознанный DX-override, чем регресс тома статики — фиксирую для ревьюера, не как дефект мержа.
**Место:** `apps/api/docker-compose.yml` ~76–88; `apps/api/Dockerfile` caddy stage.
**Сценарий отказа:** устаревший хостовый Caddyfile после смены `@api` в репо без пересборки ожидания — маршруты не те, что в image; статика при этом уже не залипает.
**Уверенность:** подтверждено
**Severity:** info

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` на money-путях / `toFixed` / графиков.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Diff не трогает SQL, tenant-scope, RLS, сессии, курсоры. `module-host-env` только читает JSON манифестов модулей с диска/env.
- Секретов в code diff нет (в тестах — прежние фикстурные `SESSION_SIGNING_SECRET`/`*_CURSOR_SECRET` вида `0123…`, не боевые).
- `sourcemap: false` в `apps/admin/vite.config.ts` + проверка отсутствия `*.map` в образе Caddy (при доступном Docker) — снижает утечку исходников SPA. XSS/HTML-поверхностей diff не добавляет.

### MODULES_CONFIG / MODULES_FILE (FND-API-35)

- Пустой/whitespace `MODULES_CONFIG` больше не «заслоняет» `MODULES_FILE` — fallback покрыт тестами.
- Приоритет содержательного `MODULES_CONFIG` над `MODULES_FILE` сохранён.
- Относительные пути отвергаются (`isAbsolute`); `resolve(process.cwd(), …)` убран — нет зависимости от cwd.
- Невалидный JSON / битый файл / невалидный манифест → `ModuleHostStartupError` + structured log с `source`.
- Экспорт `MODULES_FILE_ENV` из `index.ts` согласован.

### Deploy / stale static (FND-API-34)

- Том `admin-static` удалён из volumes и mount’ов api/caddy.
- Stage `FROM caddy:… AS caddy` копирует `apps/admin/dist` → `/srv` и Caddyfile в образ.
- Compose `caddy.build.target: caddy` — статика из image, не из named volume.
- Финальный Node-образ по-прежнему кладёт `apps/admin/dist` себе (избыточно для раздачи через Caddy, без security-регресса).

### Локали / хост

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ/locale хоста. Сообщения ошибок module-host — технические EN в логах.

### Регрессии и вакуум

- Новых `it.skip` / `it.fails` / `todo` / `.only` на месте дефекта нет; `describe.skipIf(!dockerAvailable|!caddyAvailable)` — гейт по наличию инструмента, не вакуум бага.
- Негативы module-host-env проверяют exact `field`/`reason` (не OR-списки) — хорошо против вакуума.
- FND-API-36 закрывает двусторонний drift для **текущего** пересечения списков; дыра закрытого `CANDIDATE_ROOTS` — находка 1.
- Проглоченный `git apply` — находка 2.

### Docs / inbox в диапазоне (вторично)

- Done-отчёты pair2/pair3/grok и диспетчи FND-API-37 / FND-DB-18 — не код-аудит этого отчёта.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-b6f99c1f` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-b6f99c1f.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Расширить FND-API-36: извлекать корни builtin из реализации/`isBuiltinRoute` (или общий список), а не из закрытого `CANDIDATE_ROOTS`. (2) В docker-тесте не глотать apply — fail или явный skip с причиной. (3) Опционально убрать/задокументировать bind-mount Caddyfile vs image COPY. |

## Итог

Код-мерж FND-API-34/35/36 в целом целевой: stale static volume убран, sourcemap выключен, MODULES_FILE не заслоняется пустым MODULES_CONFIG, относительные пути запрещены. Критичных/высоких находок нет. Две низкие (закрытый probe-list sync-теста; silent git apply) и один info (bind-mount Caddyfile).
