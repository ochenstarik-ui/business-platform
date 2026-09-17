# Непройденные тесты FND-API-62: служба настроек модулей ModuleSettingsService

- **Ветка:** `pair3/module-settings-service`
- **Дата:** 2026-09-17
- **Тестировщик:** `agy3-test`

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию).
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок).
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов монорепозитория собраны успешно).
- `npm test` (`vitest run`) — **НЕ ПРОЙДЕН** (2 теста упали из-за ошибки компиляции `module-settings.ts` при сборке Docker-образа в `apps/api/tests/serve-admin.test.ts`).

---

## Статус тестов компонентов

- `apps/api/tests/module-settings.test.ts` — **35 тестов пройдены успешно** (0 упало, 0 пропущено).
  - Выполнены требования замечания приёмки 3 и 4: испытательный двойник обучен отвечать на `BEGIN`, `COMMIT`, `ROLLBACK` и `SELECT set_config`.
  - Добавлены тесты жизненного цикла транзакции и изоляции арендатора: обязательное открытие сделки `BEGIN`, установка арендатора строго из контекста через `SELECT set_config('app.tenant_id', ...)`, фиксация `COMMIT`, откат `ROLLBACK` при сбое, защита от подмены арендатора параметрами запроса.
  - Измерения вхождений терминов в тестовом файле:
    - `set_config`: 12
    - `BEGIN`: 11
    - `COMMIT`: 12
    - `ROLLBACK`: 3
    - `mock`: 8
- `apps/api/tests/entity-records.test.ts` — **89 тестов пройдены успешно** (100%).
- `apps/api/tests/entity-types-fields.test.ts` — **60 тестов пройдены успешно** (100%).

---

## Список непройденных проверок

### 1. `apps/api/tests/serve-admin.test.ts > FND-API-27: Serve Admin SPA & API reverse proxy configuration > Docker image build and artifacts verification > builds the Docker image from a clean context and ensures both apps/api/dist and admin static files are present in the final image`

- **Файл:** `apps/api/tests/serve-admin.test.ts:352:16`
- **Чего ждал:** Успешной сборки Docker-образа приложения из чистого контекста через `docker build` (прогон `prepare-runtime.sh` и сборка SPA админки).
- **Что получил:** Ошибка компиляции TypeScript внутри шага сборки Docker-образа:
  ```text
  apps/api/src/module-settings.ts(16,8): error TS2307: Cannot find module '@krona/config' or its corresponding type declarations.
  ERROR: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
  ```

### 2. `apps/api/tests/serve-admin.test.ts > FND-API-34: Stale static and sourcemaps leakage prevention > Docker image verification for Caddy and sourcemaps > builds Caddy target and verifies /srv contains index.html and no .map files are present`

- **Файл:** `apps/api/tests/serve-admin.test.ts:447:16`
- **Чего ждал:** Успешной сборки стадии caddy в Dockerfile с верификацией отсутствия sourcemap-файлов и наличия статических артефактов.
- **Что получил:** Ошибка сборки стадии `build` из-за той же ошибки компиляции `module-settings.ts`:
  ```text
  apps/api/src/module-settings.ts(16,8): error TS2307: Cannot find module '@krona/config' or its corresponding type declarations.
  ERROR: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
  ```

---

## Причина и необходимые действия кодера

1. В файле `apps/api/src/module-settings.ts` строка 16 содержит импорт из пакета `@krona/config`:
   ```ts
   import {
     applySettingsDefaults,
     normalizeSettingsSchema,
     validateSettingsValues,
     type NormalizedSettingsSchema,
     type SettingsValue,
   } from '@krona/config';
   ```
2. Скрипт подготовки Docker-рантайма `apps/api/scripts/prepare-runtime.sh` компилирует пакеты:
   - `core` (`tsconfig.core-docker.json`)
   - `contracts` (`tsconfig.contracts-docker.json`)
   - `db` (`tsconfig.db-docker.json`)
   - `api` (`tsconfig.docker.json`)
   Пакет `@krona/config` в `prepare-runtime.sh` и `apps/api/tsconfig.docker.json` не включён и в каталог `apps/api/.docker/` не копируется. Из-за этого вызов `tsc --project apps/api/tsconfig.docker.json` внутри Docker завершается ошибкой `TS2307: Cannot find module '@krona/config'`.
3. **Что нужно сделать кодеру (`agy3-codex`):**
   - Настроить поддержку сборки пакета `@krona/config` в Docker-рантайме `apps/api` (добавить сборку и маппинг в `apps/api/scripts/prepare-runtime.sh`, `apps/api/tsconfig.docker.json` и `apps/api/config-runtime-package.json`), либо скорректировать импорты в `apps/api/src/module-settings.ts` так, чтобы рантайм компилировался в изолированном Docker-окружении.
   - Прогнать `npx vitest run apps/api/tests/serve-admin.test.ts` и `npm test`.
   - После получения 0 падений вернуть задачу в `review` с отчётом.

---

## Отчёт кодера (agy-codex) по rework

- **Ветка**: `pair3/module-settings-service`
- **Пакет**: `apps/api`
- **Коммиты**:
  - `d4ca4e9` fix(api): провести пакет config в runtime-образ API для Docker

### Что сделано
1. Добавлена конфигурация сборки пакета `@krona/config` в изолированный Docker-рантайм API:
   - Создан `apps/api/tsconfig.config-docker.json` для трансляции `@krona/config` в `apps/api/.docker/config/dist`.
   - Создан `apps/api/react-docker-shim.d.ts` с типовыми декларациями для сборки темы без внешних зависимостей.
   - Создан `apps/api/config-runtime-package.json` с описанием пакета `@krona/config`.
   - В `apps/api/tsconfig.docker.json` добавлен путь сопоставления `@krona/config`.
   - В `apps/api/scripts/prepare-runtime.sh` включена компиляция `tsconfig.config-docker.json` и копирование метаданных в `.docker/config`.
   - В `apps/api/Dockerfile` добавлено копирование `.docker/config` в production-слой `node_modules/@krona/config`.
2. Прогон тестов `serve-admin.test.ts`:
   - Сборка образа Docker из чистого контекста и проверка артефактов dist/admin: успешно.
   - Сборка Caddy target и проверка отсутствия sourcemap: успешно.
   - Все 20 тестов в `apps/api/tests/serve-admin.test.ts` пройдены.
3. Полный прогон `npm test` по всему монорепозиторию:
   - 237 файлов проверок пройдены, 1 пропущен, 0 упало (12167 тестов успешно).
4. Проверки качества:
   - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений.
   - `npm run typecheck` (`tsc --build`): 0 ошибок компиляции.
   - `npm run build` (`turbo run build`): 15 пакетов собраны успешно.

### Что спорно
Все замечания реворка устранены, гейт полностью зелёный. Таблица `module_settings` ожидает слияния ветки миграций FND-DB-28 полосы pair-2.

