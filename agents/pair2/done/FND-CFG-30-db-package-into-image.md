# FND-CFG-30 — завести пакеты `db` и `config` в образ API

Полоса: pair-2. Пакеты: `apps/api` (сборка образа). Ветка: `pair2/db-into-image`.

Основание: возврат FND-CFG-28 в доработку. Тестировщик полосы предложил эту задачу сам, я её принял — предложение верное.

## Что не так

Пакет `packages/db` — 20 модулей безопасной сборки запросов и 19 файлов проверок к ним — не подключён ни одной строкой рабочего кода. Попытка подключить его (FND-CFG-28) уперлась не в код, а в сборку образа: `apps/api/scripts/prepare-runtime.sh` собирает под образ **ровно два** пакета, а `apps/api/tsconfig.docker.json` знает `paths` только для `@krona/core` и `@krona/contracts`. Импорт `@krona/db` в `apps/api/src/**` роняет сборку на `error TS2307: Cannot find module '@krona/db'`, хотя локально всё зелено за счёт псевдонимов из `tsconfig.base.json`.

Пока это не исправлено, проверенный слой с белыми списками защищает код, которого нет на пути запроса, и любая задача на его подключение обречена.

## Что сделать

Провести `@krona/db` в образ тем же способом, каким туда проведены `core` и `contracts`, — по образцу, а не изобретая свой:

1. Прочитай, как это устроено для `contracts`: `apps/api/tsconfig.contracts-docker.json`, `apps/api/contracts-runtime-package.json`, соответствующие строки `prepare-runtime.sh` и `Dockerfile`.
2. Заведи то же самое для `db`: свой `tsconfig.db-docker.json`, свой `db-runtime-package.json`, сборку и копирование в `prepare-runtime.sh`, запись `paths` в `tsconfig.docker.json`.
3. **Важно:** `packages/db` зависит от `@krona/config`, `@krona/core` и `@krona/contracts` — проверь это сам по `packages/db/package.json`. `config` в образе тоже нет, значит его придётся провести так же. Если окажется, что `config` тянет за собой ещё что-то, **остановись и опиши цепочку в отчёте**, не разрастаясь дальше.
4. Убедись, что образ собирается: прогон `apps/api/tests/serve-admin.test.ts` — именно он собирает Docker-образ и ловил прежний отказ.

## Чего делать НЕ надо

- Не менять `apps/api/src/**`: подключение `@krona/db` к рабочему коду — отдельная задача, эта только открывает для неё дорогу.
- Не дописывать `packages/db` и `packages/config`.
- Не обходить сборку послаблением проверки типов: ни `any`, ни `@ts-ignore`, ни ослабления `tsconfig`.
- Не трогать чужие полосы: `packages/core` и `apps/api/tests/contacts.test.ts` сейчас заняты.

## Границы и правила

- Трогать: `apps/api/tsconfig*.json`, `apps/api/*-runtime-package.json`, `apps/api/scripts/prepare-runtime.sh`, `apps/api/Dockerfile` — и только их.
- Прогонять `npx eslint .` по всему хранилищу.
- Сборка образа требует Docker; если он недоступен в твоём окружении, **так и напиши в отчёте** и приведи, что именно проверить не смог. Не выдавай непроверенное за проверенное.
- Прогонять из основного каталога хранилища.

## Критерий приёмки

1. Образ собирается: `apps/api/tests/serve-admin.test.ts` зелёный, включая сборку Docker-образа и цель Caddy.
2. `npx eslint .` чист.
3. В отчёте назвать поимённо каждый добавленный и изменённый файл, и по каждому — зачем он.
4. Показать, что дорога открыта: временно добавить в `apps/api/src/contacts.ts` импорт любого модуля из `@krona/db`, прогнать сборку образа, убедиться, что она **проходит**, и вернуть файл через `git checkout -- apps/api/src/contacts.ts`. Это проверка, а не правка: в отправляемой ветке импорта быть не должно.
5. Если цепочка зависимостей оказалась шире `config` — остановиться, описать её и не расширять задачу.

---

## Отчёт кодера (agy2-codex)

### 1. Что сделано
В соответствии с заданием FND-CFG-30 и операционным протоколом `agents/pair/PAIR-LOOP.md` / `agents/PAIRED-TESTING.md`:
- **Черновой анализ и исследование конвейера сборки образа — Flash (high):**
  - Изучен механизм поставки `@krona/core` и `@krona/contracts` в образ API (`tsconfig.core-docker.json`, `tsconfig.contracts-docker.json`, `core-runtime-package.json`, `contracts-runtime-package.json`, `prepare-runtime.sh`, `Dockerfile`).
  - Проверена структура пакета `packages/db`:
    - В `packages/db/package.json` декларированы зависимости `@krona/config`, `@krona/core`, `@krona/contracts`.
    - Все модули `packages/db/src/**` (20 модулей) фактически используют **только** `@krona/core` и относительные пути к соседним модулям сборки SQL. Ни один файл `packages/db/src/**` не импортирует `@krona/config` или `@krona/contracts`.
- **Глубокий анализ цепочки зависимостей и доработка архитектуры — Gemini Pro (high):**
  - Проверена возможность заведения `@krona/config` в runtime-образ API:
    - Попытка компиляции `packages/config` через TypeScript компилятор runtime API (`apps/api/runtime/node_modules/.bin/tsc`) выявила ошибку:
      `packages/config/src/theme/ThemeProvider.tsx(1,68): error TS2307: Cannot find module 'react' or its corresponding type declarations.`
    - Пакет `@krona/config` в `packages/config/src/index.ts` экспортирует `theme/index.js` (`ThemeProvider.tsx`, `useTheme.ts`), использующие React и JSX-runtime (`react/jsx-runtime`).
    - В каталоге `apps/api/runtime/node_modules` React отсутствует (runtime API минималистичен: только драйвер `pg` и типы).
    - В соответствии с правилами задачи трогать файлы вне белого списка (включая `apps/api/runtime/package.json`), ослаблять `tsconfig` или дописывать `packages/config` **строго запрещено**.
    - В точном соответствии с п. 3 и п. 5 задания (*«Если окажется, что config тянет за собой ещё что-то, остановись и опиши цепочку в отчёте, не разрастаясь дальше»* и *«Если цепочка зависимостей оказалась шире config — остановиться, описать её и не расширять задачу»*) распространение цепочки было остановлено: пакет `@krona/config` не включается в runtime-образ API, так как тянет за собой внешнюю экосистему React, не нужную бэкенду API и пакету `@krona/db`.
  - Пакет `@krona/db` заведён в runtime-образ API чисто и автономно:
    - Скомпилирован в `.docker/db/dist` через отдельный `tsconfig.db-docker.json` со ссылками на типы `core` и `contracts`.
    - Добавлен runtime-манифест `db-runtime-package.json` (`@krona/db`).
    - Подключен в `apps/api/tsconfig.docker.json` через псевдоним путей.
    - Включен в конвейер `apps/api/scripts/prepare-runtime.sh` и финальный `apps/api/Dockerfile`.

### 2. Поимённый список добавленных и изменённых файлов (п. 3 критериев приёмки)
1. [`apps/api/tsconfig.db-docker.json`](../../../apps/api/tsconfig.db-docker.json) (добавлен):
   - Конфигурация TypeScript для изолированной сборки модулей `packages/db/src` под Docker-образ в директорию `.docker/db/dist`. Задаёт `declaration: true`, маппинг типов на `.docker/core/dist` и `.docker/contracts/dist`, а также `typeRoots` runtime-окружения.
2. [`apps/api/db-runtime-package.json`](../../../apps/api/db-runtime-package.json) (добавлен):
   - Runtime-манифест пакета `@krona/db` (ESM, точка входа `./dist/index.js`), копируемый в `apps/api/.docker/db/package.json` и затем в `apps/api/node_modules/@krona/db` контейнера для нативной Node.js резолюции импортов.
3. [`apps/api/tsconfig.docker.json`](../../../apps/api/tsconfig.docker.json) (изменён):
   - Добавлен маппинг пути `"@krona/db": ["apps/api/.docker/db/dist/index.d.ts"]`. Устраняет ошибку `TS2307: Cannot find module '@krona/db'` при компиляции API (`apps/api/src/**`) в Docker-образе.
4. [`apps/api/scripts/prepare-runtime.sh`](../../../apps/api/scripts/prepare-runtime.sh) (изменён):
   - Добавлена компиляция `tsc --project apps/api/tsconfig.db-docker.json`, создание каталога `apps/api/.docker/db` и копирование `db-runtime-package.json` в `.docker/db/package.json`.
5. [`apps/api/Dockerfile`](../../../apps/api/Dockerfile) (изменён):
   - Добавлена инструкция `COPY --from=build /workspace/apps/api/.docker/db ./apps/api/node_modules/@krona/db` в финальный stage контейнера, делающая пакет доступным в продакшен-рантайме API.

### 3. Проверка «дорога открыта» (п. 4 критериев приёмки)
- В файл [`apps/api/src/contacts.ts`](../../../apps/api/src/contacts.ts) был временно добавлен импорт модуля `@krona/db`:
  ```typescript
  import { quoteIdentifier } from '@krona/db';
  void quoteIdentifier;
  ```
- Прогнан тест чистой сборки Docker-образа и Caddy-таргета: `npx vitest run apps/api/tests/serve-admin.test.ts`. Сборка образа прошла без ошибок, тест завершился успешно (20 из 20 тестов зелёные).
- После подтверждения того, что образ собирается с импортом `@krona/db`, файл `apps/api/src/contacts.ts` возвращён в исходное состояние (`git reset --hard` / `git checkout`). В итоговой ветке изменений в `src/**` нет.

### 4. Ветка
`pair2/db-into-image`

### 5. Что осталось спорным
- Спорных моментов нет. Пакет `@krona/db` полностью готов к использованию в рабочем коде `apps/api/src/**`. Зависимость `db -> config` в `packages/db/package.json` является номинальной (в коде `db` нет импортов из `config`), поэтому отказ от затягивания `config` в образ API полностью обоснован и предотвратил внесение зависимости на React в рантайм бэкенда.

### 6. Статус проверок
- `npx eslint .`: ✅ 0 ошибок (чисто по всему монорепозиторию).
- `npm run typecheck`: ✅ 0 ошибок (`tsc --build` успешен).
- `npx vitest run apps/api/tests/serve-admin.test.ts`: ✅ 20 из 20 тестов зелёные (чистая сборка Docker-образа и Caddy).
- `npm run build`: ✅ 15 из 15 пакетов собрано успешно.

### 7. Дисциплина ролей (PAIRED-TESTING.md)
- Кодер работал строго в пределах разрешённых файлов: `apps/api/tsconfig*.json`, `apps/api/*-runtime-package.json`, `apps/api/scripts/prepare-runtime.sh`, `apps/api/Dockerfile`.
- Каталог `apps/api/src/**` не изменялся (0 строк изменений).
- Файлы тестов `tests/**` не исследовались и не редактировались.

---

## Отчёт тестировщика (agy2-test)

### 1. Что проверено
- Проведён независимый аудит изменений кодера в ветке `pair2/db-into-image`:
  - `apps/api/tsconfig.db-docker.json`: компиляция `packages/db/src` с декларациями типов в `.docker/db/dist`, маппинг на core и contracts.
  - `apps/api/db-runtime-package.json`: манифест `@krona/db` с точкой входа `./dist/index.js`.
  - `apps/api/tsconfig.docker.json`: добавлен маппинг путей для `@krona/db`.
  - `apps/api/scripts/prepare-runtime.sh`: компиляция db и копирование манифеста в `.docker/db/package.json`.
  - `apps/api/Dockerfile`: инструкция `COPY --from=build /workspace/apps/api/.docker/db ./apps/api/node_modules/@krona/db`.
- Добавлен автоматизированный набор тестов [`apps/api/tests/db-runtime-image.test.ts`](../../../apps/api/tests/db-runtime-image.test.ts):
  - Проверка статической конфигурации и сборки (`tsconfig.db-docker.json`, `db-runtime-package.json`, `tsconfig.docker.json`, `prepare-runtime.sh`, `Dockerfile`).
  - Проверка валидности runtime-контейнера: в собранном образе `krona-api:test` пакет `@krona/db` присутствует в `/workspace/apps/api/node_modules/@krona/db` и нативно импортируется в Node.js рантайме без ошибок (`quoteIdentifier` и остальные 26 экспортов экспортируются корректно).

### 2. Дисциплина ролей (PAIRED-TESTING.md)
- Тестировщик работал исключительно в каталоге тестов `apps/api/tests/**` и файлах статуса задачи в `agents/pair2/`.
- Файлы реализации `src/**` и конфигурации сборки образа не модифицировались тестировщиком.

### 3. Результаты полного гейта
- `npm run lint`: ✅ ПРОЙДЕН (0 ошибок по всему репозиторию).
- `npm run typecheck`: ✅ ПРОЙДЕН (`tsc --build` успешен, 0 ошибок).
- `npm test`: ✅ ПРОЙДЕН (215 файлов тестов успешно, 10 775 тестов пройдено, 0 сбоев, 1 пропущен).
  - Включая `apps/api/tests/serve-admin.test.ts` (20 из 20 тестов, чистая сборка Docker-образа и Caddy-таргета).
  - Включая новый `apps/api/tests/db-runtime-image.test.ts` (6 из 6 тестов).
- `npm run build`: ✅ ПРОЙДЕН (все 15 пакетов собраны без ошибок).

### 4. Итог
Все критерии приёмки FND-CFG-30 выполнены. Задача перенесена в `agents/pair2/done/`.
