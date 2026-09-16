# Отчёт о возврате задачи FND-CFG-28 в rework

- **Ветка:** `pair2/db-bridge`
- **Задача:** `FND-CFG-28` (перевод отбора контактов на сборку через `@krona/db`)
- **Статус гейта:** Не пройден `npm test` (2 непройденных теста в `apps/api/tests/serve-admin.test.ts`).

---

## Непройденные тесты

### 1. `apps/api/tests/serve-admin.test.ts > FND-API-34: Stale static and sourcemaps leakage prevention > Docker image build and artifacts verification > builds the Docker image from a clean context and ensures both apps/api/dist and admin static files are present in the final image`
- **Чего ждал:** Успешной сборки Docker-образа API и админки из чистого контекста (`docker build -f apps/api/Dockerfile -t krona-api:test .`) с наличием скомпилированных артефактов в `/workspace/apps/api/dist` и `/workspace/apps/admin/dist`.
- **Что получил:** Отказ сборки Docker на шаге `[build 8/8] RUN bash apps/api/scripts/prepare-runtime.sh ...`:
  ```
  apps/api/src/contacts.ts(33,8): error TS2307: Cannot find module '@krona/db' or its corresponding type declarations.
  ERROR: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit   && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
  ```

### 2. `apps/api/tests/serve-admin.test.ts > FND-API-34: Stale static and sourcemaps leakage prevention > Docker image verification for Caddy and sourcemaps > builds Caddy target and verifies /srv contains index.html and no .map files are present`
- **Чего ждал:** Успешной сборки Docker-цели Caddy с валидацией статических файлов без `.map`.
- **Что получил:** Отказ сборки Docker на том же шаге `[build 8/8] RUN bash apps/api/scripts/prepare-runtime.sh ...`:
  ```
  apps/api/src/contacts.ts(33,8): error TS2307: Cannot find module '@krona/db' or its corresponding type declarations.
  ERROR: process "/bin/sh -c bash apps/api/scripts/prepare-runtime.sh   && npm ci --workspace=@krona/admin --include-workspace-root --prefer-offline --no-audit   && (cd apps/admin && npm exec -- vite build)" did not complete successfully: exit code: 2
  ```

---

## Анализ причины

В [`apps/api/src/contacts.ts`](../../../apps/api/src/contacts.ts#L28-L33) добавлен импорт модулей построения SQL из пакета `@krona/db`:
```typescript
import {
  buildOrderByClause,
  buildTenantScope,
  buildWhereEquals,
  quoteIdentifier,
  quoteQualifiedIdentifier,
} from '@krona/db';
```

При локальном прогоне `npm run build` и `npx vitest run apps/api/tests/contacts.test.ts` проект компилируется благодаря монорепозиторным алиасам путей в корневом `tsconfig.base.json`.

Однако при сборке Docker-образа API скрипт [`apps/api/scripts/prepare-runtime.sh`](../../../apps/api/scripts/prepare-runtime.sh#L12) запускает компиляцию с изолированным конфигурационным файлом:
`apps/api/runtime/node_modules/.bin/tsc --project apps/api/tsconfig.docker.json`.

Файл [`apps/api/tsconfig.docker.json`](../../../apps/api/tsconfig.docker.json) переопределяет секцию `paths`, задавая сопоставления **только** для `@krona/core` и `@krona/contracts`:
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "composite": false,
    "declaration": false,
    "declarationMap": false,
    "paths": {
      "@krona/core": ["apps/api/.docker/core/dist/index.d.ts"],
      "@krona/contracts": ["apps/api/.docker/contracts/dist/index.d.ts"]
    },
    "typeRoots": ["./runtime/node_modules/@types"]
  },
  "references": []
}
```

Пакет `@krona/db` в `paths` отсутствует, в каталоге `apps/api/runtime/node_modules` его нет, и многоэтапный [`apps/api/Dockerfile`](../../../apps/api/Dockerfile) не копирует его в runtime-образ.

В результате компилятор TypeScript внутри Docker-сборки падает с ошибкой `TS2307: Cannot find module '@krona/db'`, что ломает прогон `apps/api/tests/serve-admin.test.ts` и общий гейт `npm test`.

---

## Препятствие в границах задачи и эскалация ревьюеру

В соответствии с разделом «Границы и правила» задания FND-CFG-28:
> «Кодер правит только `apps/api/src/contacts.ts`. Пакет `packages/db/src/**` **не менять** — он чужой и проверен своими тестами.
> Каталог `apps/api/tests/**` — зона тестировщика.»

Кодер не имеет права изменять:
- `apps/api/scripts/prepare-runtime.sh`
- `apps/api/tsconfig.docker.json`
- `apps/api/Dockerfile`
- `apps/api/core-runtime-package.json` / вспомогательные конфиги docker runtime.

Таким образом, «разведка боем» выявила системное архитектурное препятствие:
`apps/api` не может использовать пакет `@krona/db` без включения `@krona/db` в инфраструктуру Docker runtime `apps/api`.

### Требуемые действия:
1. **Кодеру:** зафиксировать проблему в отчёте или предложить решение в рамках `src/**` (если возможно изолировать зависимость без поломки компиляции `tsconfig.docker.json`).
2. **Ревьюеру (claude):** принять решение:
   - Либо разрешить доработку Docker runtime (`prepare-runtime.sh`, `tsconfig.docker.json`, `Dockerfile`) для включения `@krona/db` в сборку API;
   - Либо скорректировать подход к интеграции `@krona/db` в сервисы `apps/api`.
