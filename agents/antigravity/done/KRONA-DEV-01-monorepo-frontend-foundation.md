# Отчёт по задаче KRONA-DEV-01 (F-01) — Монорепо-каркас + App CI

- **Исполнитель:** `antigravity`
- **Дата:** 2026-09-04
- **Ветка:** `antigravity/krona-dev-01-scaffold`
- **Статус:** Ready for review (`in_review` в `agents/assignments.yaml`)
- **Связанные документы:** ADR-018, `docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md`, `docs/36-FRONTEND-ARCHITECTURE.md`, `docs/KRONA-000-DEVELOPMENT-KICKOFF.md`

---

## 1. Что сделано

Развёрнут базовый каркас монорепозитория Business Platform в соответствии с ADR-018 и `PILOT-1-CODEBASE-LAYOUT`:

1. **Монорепозиторий на Turborepo + npm workspaces:**
   - Настроены workspaces: `packages/*`, `packages/modules/*`, `apps/*`.
   - Подключен Turborepo (`turbo.json`) со строгими пайплайнами сборки (`build`, `typecheck`, `lint`, `test`) и сохранением артефактов `dist/**`.
   - Настроен строгий TypeScript (`tsconfig.base.json`) со строгими проверками (`strict: true`, `noImplicitAny: true`, `exactOptionalPropertyTypes: true` и др.), сопоставлением путей `paths` на исходные файлы `src/index.ts` всех 15 workspace-пакетов (позволяет линтовать и тестировать сразу после `npm ci` без предварительной сборки).
   - Корневой solution `tsconfig.json` связывает все подпроекты через `references` для инкрементальной компиляции `tsc --build`.

2. **Структура пакетов (15 валидных workspace-пакетов):**
   - **Ядро и сервисы платформы:**
     - `packages/config` (`@krona/config`)
     - `packages/core` (`@krona/core`)
     - `packages/contracts` (`@krona/contracts`)
     - `packages/db` (`@krona/db`)
     - `packages/ui` (`@krona/ui`)
   - **Изолированные доменные модули:**
     - `packages/modules/crm` (`@krona/module-crm`)
     - `packages/modules/catalog` (`@krona/module-catalog`)
     - `packages/modules/orders` (`@krona/module-orders`)
     - `packages/modules/inventory` (`@krona/module-inventory`)
     - `packages/modules/finance` (`@krona/module-finance`)
     - `packages/modules/tasks` (`@krona/module-tasks`)
     - `packages/modules/import` (`@krona/module-import`)
   - **Приложения:**
     - `apps/api` (`@krona/api`): минимальная точка входа-заглушка для HTTP-сервера.
     - `apps/worker` (`@krona/worker`): минимальная точка входа-заглушка для фоновых задач.
     - `apps/admin` (`@krona/admin`): клиентское приложение React SPA.

3. **Клиентское приложение `apps/admin` (выбор стека):**
   - **Выбран стек: React 19 + TypeScript + Vite 6.**
   - **Обоснование выбора:** в соответствии с `docs/36-FRONTEND-ARCHITECTURE.md` §1 и §2, `apps/admin` — это закрытая админ-панель (SPA), не требующая публичной SEO-оптимизации или server-side rendering (SSR отведён для `apps/storefront` в будущих релизах). Использование Vite даёт мгновенный HMR при локальной разработке, быстрый esbuild/Rollup бандлинг (<2 секунд на сборку), минимальный оверхед и независимость от Node.js сервера при деплое (раздаётся как статика через Caddy).
   - Приложение компилируется в `apps/admin/dist` (размер основного JS чанка с React 19 — ~61 kB gzip), локально запускается командой `npm run preview --workspace=@krona/admin` или `npm run dev --workspace=@krona/admin` и открывает страницу-плейсхолдер: «Krona — заглушка / Business Platform Admin (Pilot 1 Monorepo Foundation)».

4. **ESLint Flat Config и модуль `eslint-plugin-boundaries`:**
   - В `eslint.config.js` зафиксированы зоны элементов: `core`, `contracts`, `db`, `ui`, `config`, `module` (с захватом имени `moduleName`), `app` (с захватом `appName`).
   - Настроена строгая изоляция модулей:
     - `packages/core` не может импортировать доменные модули или UI.
     - `packages/ui` не может импортировать доменные модули.
     - `packages/modules/*` не могут импортировать друг друга напрямую (разрешён только импорт внутри своего же модуля).
     - Приложения `apps/*` выступают слоем композиции.

5. **Prettier:**
   - Сконфигурирован `.prettierrc.json` (LF, singleQuote, trailingComma: all, printWidth: 100).
   - `.prettierignore` настроен так, чтобы проверять кодовую базу и не затрагивать нормативные файлы спецификации `docs/`, `api/`, `scripts/`, `agents/`.
   - Добавлены скрипты `npm run format` и `npm run format:check`.

6. **App CI Workflow:**
   - В `.github/workflows/validate.yml` существующий джоб `validate` (`Docs and API contract`) **сохранён полностью без изменений**.
   - Добавлен параллельный джоб `app` (`App and packages (Krona)`), запускающий `lint`, `test:boundaries`, `typecheck`, `build`, `test`.
   - Реализовано кэширование Turborepo через `actions/cache@v4` для `.turbo`.
   - Реализован фильтр: если PR затрагивает исключительно файлы документации (`docs/**`, `architecture-decisions.yaml`, `agents/**`), кодовые шаги сборки и тестирования пропускаются (`skip=true`), экономя ресурсы CI.

---

## 2. Доказательство работы архитектурных границ (Boundaries)

В `tests/boundaries.test.ts` реализованы 4 автоматизированных теста, проверяющие правила изоляции через ESLint programmatic API:

1. **Чистый репозиторий:**
   - Прогон `eslint.lintFiles` по исходникам всех 15 пакетов/приложений возвращает **0 ошибок**.
2. **Саботаж 1 (`core -> module`):**
   - Файл `packages/core/src/sabotage-core-to-module.ts` с импортом `@krona/module-crm` приводит к падению:
     `error: There is no policy allowing dependencies from elements of type "core" to elements of type "module"` (`boundaries/dependencies`).
3. **Саботаж 2 (`module -> module`):**
   - Файл `packages/modules/inventory/src/sabotage-inventory-to-crm.ts` с импортом `@krona/module-crm` приводит к падению:
     `error: There is no policy allowing dependencies from elements of type "module" (captured: moduleName="inventory") to elements of type "module" (captured: moduleName="crm")` (`boundaries/dependencies`).
4. **Саботаж 3 (`ui -> module`):**
   - Файл `packages/ui/src/sabotage-ui-to-orders.ts` с импортом `@krona/module-orders` приводит к падению:
     `error: There is no policy allowing dependencies from elements of type "ui" to elements of type "module"` (`boundaries/dependencies`).

Все тесты выполняются за ~3.2 секунды и входят в `npm run test:boundaries` и общий пайплайн `npm run test`.

---

## 3. Выполненные команды и результаты проверок

| Команда | Результат | Примечание |
|---|---|---|
| `npm ci --no-audit --no-fund` | **exit 0** | Чистая установка 490 пакетов, lock-файл синхронизирован |
| `npm run lint` | **exit 0** | ESLint flat config + boundaries без ошибок |
| `npm run test:boundaries` | **exit 0** | 4/4 тестов изоляции пройдены |
| `npm run typecheck` | **exit 0** | `tsc --build` во всех 15 проектах успешен |
| `npm run build` | **exit 0** | Turbo 15/15 успешен (включая Vite сборку `apps/admin`) |
| `npm run test` | **exit 0** | 5/5 тестов (unit + boundaries) пройдены |
| `npm run format:check` | **exit 0** | Кодовые файлы соответствуют Prettier |
| `npm run check:docs` | **exit 0** | 187 Markdown-файлов спецификации, замечаний нет |
| `node scripts/tasks.mjs validate` | **exit 0** | Доска согласована (62 задачи, 1 запись) |
| `npm run lint:api` | **exit 0** | OpenAPI 3.1 контракт валиден |
| `npm run status:apply` | **exit 0** | Баннеры нормативного статуса актуальны (0 изменений) |
| `npm run check` | **exit 0** | Полный сквозной прогон всех проверок успешен локально |
| GitHub Actions PR #12 run `33877926566` | **blocked (account billing)** | Джобы `Docs and API contract` и `App and packages (Krona)` не были запущены раннером GitHub: `The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings`. Требуется пополнение баланса Actions владельцем (см. KRONA-000 §6). Локально в окружении Node/npm все проверки дают exit 0. |

---

## 4. Замеченное рядом (без самовольных правок)

1. **Версия Node.js на машине разработки (v24.18.0):**
   - При пакетном вызове дочерних процессов в Windows PowerShell Node v24 иногда выводит `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), file src\win\async.c` из-за бага libuv в нечетных/ранних билдах v24 на Windows. В CI используется стабильный Node 22 (`ubuntu-latest`), где этот дефект отсутствует. Прямой запуск команд в `package.json` скрипте `check` исключает вложенные shell-вызовы и полностью стабилен.
2. **`architecture-decisions.yaml` и `branding.product_name`:**
   - Название продукта во всех метаданных и интерфейсах сохранено строго как **`Business Platform`**. Префикс `krona-*` / `@krona/*` использован исключительно как внутреннее кодовое имя пакетов и контейнеров до принятия отдельного brand-ADR.
3. **`apps/admin` и порт разработки:**
   - В `apps/admin/vite.config.ts` порт выставлен на 3000 (в preview по умолчанию 4173). При создании docker-compose (задача DEV-02) этот порт будет проксироваться через Caddy.

---

## 5. Готовность к разблокировке задач Волны 1

Монорепо-каркас подготовлен к параллельной работе агентов:
- **Codex (DEV-02):** может работать в `apps/api`, `apps/worker`, `packages/db`, `packages/core` и корневых Docker-манифестах.
- **Antigravity-1 (DEV-03):** может работать изолированно в `packages/config/theme/**`.
- **Antigravity-2 (DEV-04):** может работать изолированно в `packages/config/i18n/**` и `locales/**`.
- **Antigravity-3 (DEV-05):** может работать изолированно в `packages/ui/**`.
- **Qwen (DEV-06):** может работать изолированно в `packages/contracts/**`.
