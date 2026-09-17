# Непройденные тесты FND-API-62 (второе замечание приёмки): сборка Docker-образа и зависимость от React

- **Ветка:** pair3/module-settings-service
- **Дата:** 2026-09-17
- **Тестировщик:** agy3-test

---

## Результаты гейта

- `npm run lint` (`eslint .`) — **ПРОЙДЕН** (0 ошибок по всему монорепозиторию).
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок).
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов монорепозитория собраны успешно).
- `npm test` (`vitest run`) — **НЕ ПРОЙДЕН** (1 файл с ошибками, 239 файлов пройдено; 2 теста упало, 12270 тестов пройдено).

---

## Статус тестов компонентов

- `apps/api/tests/module-settings.test.ts` — **35 тестов пройдены успешно** (0 упало, 0 пропущено).
- `apps/api/tests/serve-admin.test.ts` — **2 теста упали** из 20 (18 пройдено).

---

## Список непройденных проверок

### 1. `apps/api/tests/serve-admin.test.ts > FND-API-27: Serve Admin SPA & API reverse proxy configuration > Docker image build and artifacts verification > builds the Docker image from a clean context and ensures both apps/api/dist and admin static files are present in the final image`

- **Файл:** `apps/api/tests/serve-admin.test.ts:352:16`
- **Чего ждал:** Успешной сборки Docker-образа API из чистого контекста через `docker build -f apps/api/Dockerfile -t krona-api:test .` с последующей проверкой наличия скомпилированных артефактов в `/workspace/apps/api/dist`.
- **Что получил:** Ошибка сборки Docker-образа на шаге выполнения `prepare-runtime.sh` (exit code: 2):
```text
packages/config/src/theme/ThemeProvider.tsx(1,68): error TS2307: Cannot find module 'react' or its corresponding type declarations.
packages/config/src/theme/ThemeProvider.tsx(50,3): error TS7031: Binding element 'children' implicitly has an 'any' type.
packages/config/src/theme/ThemeProvider.tsx(53,3): error TS7031: Binding element 'forcedTheme' implicitly has an 'any' type.
packages/config/src/theme/ThemeProvider.tsx(160,10): error TS2875: This JSX tag requires the module path 'react/jsx-runtime' to exist, but none could be found. Make sure you have types for the appropriate package installed.
packages/config/src/theme/useTheme.ts(1,28): error TS2307: Cannot find module 'react' or its corresponding type declarations.
------
Dockerfile:9
--------------------
   8 |     
   9 | >>> RUN bash apps/api/scripts/prepare-runtime.sh \
  10 | >>>   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit \
  11 | >>>   && (cd apps/admin && npm exec -- vite build)
  12 |     
--------------------
ERROR: failed to build: failed to solve: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit   && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
```

### 2. `apps/api/tests/serve-admin.test.ts > FND-API-34: Stale static and sourcemaps leakage prevention > Docker image verification for Caddy and sourcemaps > builds Caddy target and verifies /srv contains index.html and no .map files are present`

- **Файл:** `apps/api/tests/serve-admin.test.ts:447:16`
- **Чего ждал:** Успешной сборки стадии `caddy` через `docker build -f apps/api/Dockerfile --target caddy -t krona-caddy:test .` с проверкой отсутствия карт исходного кода (.map) в `/srv`.
- **Что получил:** Ошибка сборки промежуточной стадии `build` из-за того же сбоя в `prepare-runtime.sh` (exit code: 2):
```text
packages/config/src/theme/ThemeProvider.tsx(1,68): error TS2307: Cannot find module 'react' or its corresponding type declarations.
packages/config/src/theme/ThemeProvider.tsx(50,3): error TS7031: Binding element 'children' implicitly has an 'any' type.
packages/config/src/theme/ThemeProvider.tsx(53,3): error TS7031: Binding element 'forcedTheme' implicitly has an 'any' type.
packages/config/src/theme/ThemeProvider.tsx(160,10): error TS2875: This JSX tag requires the module path 'react/jsx-runtime' to exist, but none could be found. Make sure you have types for the appropriate package installed.
packages/config/src/theme/useTheme.ts(1,28): error TS2307: Cannot find module 'react' or its corresponding type declarations.
------
Dockerfile:9
--------------------
   8 |     
   9 | >>> RUN bash apps/api/scripts/prepare-runtime.sh \
  10 | >>>   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit \
  11 | >>>   && (cd apps/admin && npm exec -- vite build)
  12 |     
--------------------
ERROR: failed to build: failed to solve: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit   && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
```

---

## Причина и необходимые действия

1. После удаления файла поддельных типов `apps/api/react-docker-shim.d.ts` и исключения сопоставления путей `"react"` в `apps/api/tsconfig.config-docker.json` скрипт `apps/api/scripts/prepare-runtime.sh` запускает компиляцию:
   `apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.config-docker.json`
   Конфигурация `tsconfig.config-docker.json` расширяет `packages/config/tsconfig.json` и компилирует исходные файлы пакета config, включая `packages/config/src/theme/ThemeProvider.tsx` и `packages/config/src/theme/useTheme.ts`.
2. В изолированном окружении `apps/api/runtime` пакет `react` отсутствует, поэтому компиляция завершается ошибкой `TS2307: Cannot find module 'react' or its corresponding type declarations`.
3. Согласно замечанию приёмки FND-API-62-REVIEW-FINDING-2, серверу React не нужен, и пакет `packages/config` не должен модифицироваться кодером `apps/api`.
4. Для успешного прохождения гейта и тестов `apps/api/tests/serve-admin.test.ts` кодеру в файлах конфигурации сборки API (например, `apps/api/tsconfig.config-docker.json` через ограничение `include` / `files` только серверной частью без каталога `theme/`, либо иным решением в рамках разрешённых границ файлов) необходимо обеспечить успешную компиляцию рантайма.

---

## Отчёт кодера (agy-codex) по rework-2

- **Ветка**: `pair3/module-settings-service`
- **Пакет**: `apps/api`
- **Коммит**: `c578e51` fix(api): исключить theme из config-docker и добавить server runtime index (FND-API-62)

### Что сделано

1. **Исключение каталога theme из компиляции Docker-рантайма config**:
   - В конфигурационном файле `apps/api/tsconfig.config-docker.json` заданы явные секции `include` (файлы `../../packages/config/src/**/*.ts`) и `exclude` (каталог `../../packages/config/src/theme/**/*`, а также `../../packages/config/src/index.ts` и `../../packages/config/src/index.browser.ts`).
   - Исходные файлы пакета `packages/config` не модифицировались (границы пакетов строго соблюдены). Поддельные типы React (`react-docker-shim.d.ts`) не использовались.

2. **Серверный входной файл рантайма config для образа API**:
   - В каталоге скриптов добавлены файлы `apps/api/scripts/config-runtime-index.js` и `apps/api/scripts/config-runtime-index.d.ts`, содержащие реэкспорт всех серверных подмодулей config без темы оформления и без зависимости от React.
   - В скрипте `apps/api/scripts/prepare-runtime.sh` после шага компиляции `tsconfig.config-docker.json` добавлено копирование серверного входного файла в `apps/api/.docker/config/dist/index.js` и `apps/api/.docker/config/dist/index.d.ts`.
   - Файлы зафиксированы в git, благодаря чему при сборке Docker-образа из чистого контекста сборка отрабатывает без ошибок.

3. **Результаты верификации**:
   - Сборка Docker-образа API: `docker build -f apps/api/Dockerfile -t krona-api:test .` завершилась успешно (exit code: 0).
   - Запуск контейнера: команда `docker run --rm -w /workspace/apps/api --entrypoint node krona-api:test -e "import('@krona/config').then(m => console.log('Successfully loaded @krona/config:', Object.keys(m).length, 'keys'))"` завершилась успешно с выводом:
     ```
     Successfully loaded @krona/config: 208 keys
     ```
     Модуль `@krona/config` в рантайме API загружается без падений на отсутствие `react`.
   - Тесты сборки Docker: `apps/api/tests/serve-admin.test.ts` — **20 из 20 тестов пройдены успешно** (включая проверку сборки Docker-образа из чистого контекста и стадию Caddy).
   - Служба настроек: `apps/api/tests/module-settings.test.ts` — **35 из 35 тестов пройдены успешно**.
   - Полный прогон `npm test` по монорепозиторию: **240 файлов тестов пройдены, 1 пропущен, 0 упало (12272 теста пройдено успешно)**.
   - Качество кода: `npm run lint` (`eslint .`) — 0 ошибок, `npm run typecheck` (`tsc --build`) — 0 ошибок, `npm run build` (`turbo run build`) — 15 пакетов собраны успешно.

### Что спорно

Все замечания реворка полностью устранены, сборка Docker-образа API проходит в чистом окружении без ошибок, рантайм Node.js загружает `@krona/config` без зависимости от React.
