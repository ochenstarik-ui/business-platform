# Непройденные тесты FND-CFG-37: замечание приёмки — единый реестр видов полей

- Полоса: pair-2
- Ветка: pair2/one-list-of-field-types
- Тестировщик: agy2-test
- Дата: 2026-09-20

---

## Результаты проверочного гейта

- npm run lint (eslint .): ПРОЙДЕН (0 ошибок)
- npm run typecheck (tsc --build): ПРОЙДЕН (0 ошибок)
- npm test: НЕ ПРОЙДЕН (1 тест упал в боевом наборе monorepo + 1 тест упал в пакете contracts)
- npm run build (turbo run build): ПРОЙДЕН (все 15 пакетов монорепозитория успешно собраны)

---

## Список непройденных проверок

### 1. apps/api/tests/db-runtime-image.test.ts > FND-CFG-30: @krona/db in API Docker runtime image > Docker runtime container validation > verifies @krona/db is present and importable in krona-api:test container

- Файл: apps/api/tests/db-runtime-image.test.ts:106:27
- Чего ждал: Успешный запуск контейнера Docker `krona-api:test` и корректный динамический импорт `@krona/db` (транзитивно зависящего от `@krona/core`) в чистой среде Node.js ESM без сбоев разрешения путей модулей.
- Что получил: Процесс Node.js внутри контейнера аварийно завершился с кодом 1 и ошибкой разрешения ESM модуля:
  ```text
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/workspace/apps/api/node_modules/@krona/contracts/src/BlockContract.js' imported from /workspace/apps/api/node_modules/@krona/core/dist/field-coerce.js
  ```

---

### 2. packages/contracts/tests/field-types-registry.test.ts > FND-CFG-37 — Единый реестр видов полей и валидация подмножеств > 2. Сверка между всеми местами использования (Критерий приёмки 2) > packages/core и packages/config не нарушают границы пакетов относительными импортами из ../../contracts/src

- Файл: packages/contracts/tests/field-types-registry.test.ts:159:36
- Чего ждал: Исходные модули пакетов `packages/core` и `packages/config` не должны осуществлять относительные импорты из `src/` пакета `contracts` через `../../contracts/src/BlockContract.js`, нарушая границы слоёв архитектуры монорепозитория и ломая скомпилированный рантайм `dist/`.
- Что получил: В `packages/core/src/field-coerce.ts` и `packages/config/src/settings-schema.ts` добавлены прямые относительные импорты `from '../../contracts/src/BlockContract.js'`, обойдённые директивами `eslint-disable boundaries/dependencies` и `@ts-ignore TS6059: File is not under rootDir`.
  ```text
  AssertionError: expected '/* eslint-disable boundaries/dependen…' not to match /from\s+['"]\.\.\/\.\.\/contracts…/
  ```

---

## Аналитический диагноз расхождения

1. Механизм поломки рантайма:
   - В `packages/core/src/field-coerce.ts` импорт полного списка выполнен через относительный путь на исходники соседнего пакета:
     `import { KRONA_FIELD_TYPES, type FieldType } from '../../contracts/src/BlockContract.js';`
   - При компиляции `packages/core` компилятор `tsc` генерирует в `dist/field-coerce.js` буквальную строку импорта:
     `import { KRONA_FIELD_TYPES } from '../../contracts/src/BlockContract.js';`
   - В боевой установке и внутри Docker-контейнера пакет `@krona/core` находится в `node_modules/@krona/core`. При попытке разрешить относительный путь `../../contracts/src/BlockContract.js` рантайм Node.js ищет несуществующий каталог `node_modules/@krona/contracts/src/BlockContract.js`, что приводит к аварийному падению `ERR_MODULE_NOT_FOUND`.

2. Границы архитектурных слоёв:
   - Пакет `@krona/core` является фундаментальным базовым слоем проекта (`dependencies: {}`).
   - Пакет `@krona/contracts` находится на более высоком уровне и сам зависит от `@krona/core` (`"@krona/core": "*"`).
   - Попытка импортировать из `contracts` в `core` создаёт циклическую зависимость слоёв, запрещённую правилом линтера `boundaries/dependencies` и правилами TypeScript `TS6059`.

3. Требование постановки задачи и замечания:
   - В постановке FND-CFG-37-REVIEW-FINDING.md сказано: «Если ввоз договора куда-то не проходит по границам пакетов — скажите об этом в отчёте, не обходите молча.»
   - Обход границ через `eslint-disable` и `@ts-ignore` привёл к реальному падению боевого теста `apps/api/tests/db-runtime-image.test.ts`.
   - Рекомендуемый путь решения: разместить канонический массив `KRONA_FIELD_TYPES` в базовом слое (`packages/core`), откуда его смогут легально и чисто импортировать и `@krona/core`, и `@krona/config`, и `@krona/contracts` (реэкспортируя наружу как часть контракта блоков), либо вынести типы в выделенный базовый модуль без нарушения слоёв.
