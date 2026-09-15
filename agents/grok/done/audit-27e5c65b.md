# Post-merge audit — grok — 27e5c65b

- **Аналитик:** grok
- **Диапазон:** `a754a1d207071c04b9580321e8e4fe9b06598456..27e5c65b8c210e302d87143a03fdc3338b78578d`
- **Короткий SHA:** `27e5c65b`
- **Merge tip:** 27e5c65 — feat(deploy): собрать и раздать кабинет, починить сборку образа (FND-API-27) (#360)
- **Объём diff:** `.dockerignore`; `apps/api/Caddyfile`, `Dockerfile`, `docker-compose.yml`, `prepare-runtime.sh`, contracts docker tsconfig/package; `apps/api/tests/serve-admin.test.ts`; переносы pair-отчётов FND-API-27*
- **Дата:** 2026-09-15 (UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` в worktree `/home/box/krona/wt-grok-analyst`; сверка allowlist Caddy с `isBuiltinRoute` / module host `/api/v1`; чтение `vite.config.ts` (sourcemap); docker volume wiring в compose. Сканеры/полный `docker build` в этом тике не гонялись.

До собственных выводов отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались.

## Находки

### 1. Средняя — named volume `admin-static` перекрывает образ и легко отдаёт устаревшую/пустую статику

**Суть:** Caddy читает кабинет из volume `admin-static:/srv:ro`, а тот же volume монтируется в api поверх `/workspace/apps/admin/dist`, куда Dockerfile кладёт свежий `vite build`. Docker заполняет **пустой** named volume содержимым mount-point образа только при первом создании. После `docker compose build` / смены тега образа volume **не обновляется** — Caddy продолжит раздавать старый SPA (или пустой `/srv`, если volume уже существовал пустым). API runtime сам статику не отдаёт; mount на api нужен лишь как трюк «засеять» volume.
**Место:** `apps/api/docker-compose.yml` ~71–72, ~84–85, ~97; `apps/api/Dockerfile` ~23 (`COPY ... apps/admin/dist`).
**Сценарий отказа:** подняли стек → кабинет ок → влили новый UI/фикс → `compose build && up` без `docker volume rm …admin-static` → браузер получает старый JS/HTML; или volume создали заранее пустым → Caddy отдаёт пустой корень / SPA fallback без ассетов, API при этом жив (`/health` через @api).
**Уверенность:** подтверждено (семантика Docker named volumes + явная схема compose)
**Severity:** средняя

### 2. Средняя — production sourcemap кабинета отдаются через `file_server`

**Суть:** `apps/admin/vite.config.ts` включает `build.sourcemap: true`. Diff кладёт `apps/admin/dist` в образ и раздаёт всё дерево через Caddy `root * /srv` + `file_server`. Значит `*.js.map` (и исходники TS/TSX в map) становятся публично скачиваемыми с того же origin, что и кабинет — облегчает разбор клиентской логики, демо-веток, возможных скрытых эндпоинтов/строк.
**Место:** `apps/admin/vite.config.ts` ~12 (не в diff, но активируется новым publish path); `apps/api/Caddyfile` ~12–15; `apps/api/Dockerfile` ~23.
**Сценарий отказа:** `GET /assets/index-….js.map` (или рядом лежащий map) → 200 с исходниками админки без аутентификации на уровне Caddy.
**Уверенность:** подтверждено (конфиг vite + file_server без исключения map)
**Severity:** средняя

### 3. Низкая — allowlist Caddy расходится с будущими builtin-маршрутами без страховки

**Суть:** `@api path` — явный перечень, совпадающий с текущим `isBuiltinRoute` + `/api/v1/*` (модули). Это соответствует ТЗ FND-API-27. Но любой новый корневой builtin в `server.ts` (не под `/api/v1`), не добавленный в Caddyfile, уйдёт в SPA `try_files … /index.html` и вернёт HTML вместо JSON API — тихая функциональная регрессия на одном origin.
**Место:** `apps/api/Caddyfile` ~6–9; контраст `apps/api/src/server.ts` `isBuiltinRoute` ~325–344 (вне diff, эталон).
**Сценарий отказа:** добавили `/export` в API, забыли Caddy → кабинет/`curl` получают `index.html` 200 вместо API-ответа.
**Уверенность:** подтверждено как класс риска (сейчас список совпадает; автопроверки синхрона с `isBuiltinRoute` нет)
**Severity:** низкая

### 4. Низкая — «вакуум» относительно AMEND: docker/caddy-гейты skipIf вместо честного отказа

**Суть:** FND-API-27-AMEND просил не помечать проверку образа пропускаемой при отсутствии Docker, а честно падать. Итоговый `serve-admin.test.ts` делает `describe.skipIf(!dockerAvailable)` / `skipIf(!caddyAvailable)` с warn в консоль. На CI без docker зелёный suite не доказывает воспроизводимую сборку образа — ровно тот класс ложной уверенности, который AMEND чинил через `git archive` + build. Остальные тесты в основном читают тексты конфигов regex-ами (compose: `/admin/` проходит на любом упоминании), без проверки mount-томов.
**Место:** `apps/api/tests/serve-admin.test.ts` ~108–120, ~122, ~191, ~319+; слабость compose-assert ~288–299.
**Сценарий отказа:** CI без docker → suite green → регрессия Dockerfile/compose volume не ловится до ручного деплоя.
**Уверенность:** подтверждено (код skip + формулировка AMEND в done-доке диапазона)
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `number`/`parseFloat`/`toFixed` на money-путях, графиков. Только deploy/static/Caddy/Docker/tests конфигов.

### Изоляция арендаторов / RLS / SQL / секреты

- SQL, RLS, tenant filters, auth/session handlers в diff нет (`apps/api/src/**` не трогали — по ТЗ).
- Секретов в добавленных файлах нет; compose по-прежнему требует env-секреты через `${…:?}` (без хардкода в diff).
- Explicit API matcher вместо catch-all `/*` — правильно сужает прокси; модульные пути крыты `/api/v1` и `/api/v1/*`.

### XSS / отражение

- Нового HTML-рендера/шаблонов с user input в diff нет. Риск XSS остаётся на стороне уже существующего SPA; этот merge лишь начинает его раздавать. Отдельно зафиксированы sourcemap (находка 2), не классический reflected XSS.

### Локали / хост TZ

- Зависимостей от locale/TZ хоста в diff нет. Тесты парсят Caddyfile/Dockerfile строками без `localeCompare`.

### Регрессии (кроме находок выше)

- Переход с «весь трафик → api» на split API/static соответствует задаче; stub 501 убран.
- `.dockerignore` + отдельная компиляция `@krona/contracts` в docker-stage адресуют невоспроизводимую сборку из AMEND.
- Selective `COPY` в Dockerfile (не `COPY . .`) согласован с изоляцией контекста.

## Сводка severity

| Severity | Count |
|----------|------:|
| критическая | 0 |
| высокая | 0 |
| средняя | 2 |
| низкая | 2 |

## Порядок для ревьюера

1. Подтвердить/починить схему раздачи статики без «липкого» named volume (или документировать обязательный `volume rm` / init-копирование при каждом деплое) — находка 1.
2. Выключить production sourcemap кабинета или не публиковать `*.map` с Caddy — находка 2.
3. По желанию: тест/генерация allowlist из `isBuiltinRoute`; усилить docker-gate на CI согласно AMEND — находки 3–4.

Код не менялся. PR не открывался.
