# Пост-мерж аудит: 55d02c06 (agy-analitiks)

- **Диапазон аудита:** `214cf5d1d372d941d2d28cfb06dd136fe6da0ec6..55d02c0636d97591b7d4e86f92cb46124a1238f5`
- **Короткий SHA:** `55d02c06`
- **Merge commits в диапазоне:**
  - `55d02c0` (#207) Merge pull request 'feat(contracts): resolveModuleLoadOrder (FND-CONTRACT-1)' from grok/resolve-load-order into main
- **Затронутые файлы с кодом/контрактами:**
  - `packages/contracts/package.json`
  - `packages/contracts/src/index.browser.ts`
  - `packages/contracts/src/index.ts`
  - `packages/contracts/src/load-order.ts`
  - `packages/contracts/tests/load-order.test.ts`
  - `VALIDATION-REPORT.md`
  - `agents/grok/done/FND-CONTRACT-1-resolve-load-order.md`
  - `agents/grok/done/ЗАМЕЧАНИЕ-ПРИЁМКИ-contract-imports.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В аудитном диапазоне влита реализация резолвера порядка загрузки модулей `resolveModuleLoadOrder` (`packages/contracts/src/load-order.ts`, задача FND-CONTRACT-1 / `docs/FOUNDATION-BUILD-PLAN.md` §2 Module Loader) на базе топологической сортировки Кана (Kahn's algorithm) с детерминированным разрешением равноправных узлов по исходному порядку.

В ходе доработки приёмки по замечанию ревьюера (импорт `Result`/`ValidationError` через публичный `@krona/core`) исполнителем был добавлен альтернативный энтрипоинт `packages/contracts/src/index.browser.ts` и условие `"browser"` в `packages/contracts/package.json`.

По результатам независимого анализа изменённого кода выявлены следующие замечания:

1. **EXPORT-BROWSER-DRIFT-1 (Medium / Рассинхронизация контракта):** Функция `resolveModuleLoadOrder` исключена из браузерного энтрипоинта `packages/contracts/src/index.browser.ts`, в то время как условие `"types"` в `package.json` указывает на общий `src/index.ts`. Это создаёт скрытый дрейф между типами TypeScript и бандлером: в браузерных приложениях (`apps/admin`) импорт функции успешно проходит статический тайпчек (`tsc`), но падает при сборке Vite или в рантайме браузера с фатальной ошибкой `The requested module '@krona/contracts' does not provide an export named 'resolveModuleLoadOrder'`. Исключение чистой функции сортировки графа из браузера является побочным следствием монолитного barrel-экспорта `@krona/core` (содержащего серверный `node:crypto`), а не реальной зависимостью алгоритма от Node.js.
2. **EXPORT-MAP-ORDER-1 (Low / Конфигурация экспорта):** В `packages/contracts/package.json` условие `"types"` в мапе `exports["."]` объявлено после `"browser"` и `"import"`. Согласно спецификации Node.js и документации TypeScript (Conditional Exports), условие `"types"` обязано следовать первым.
3. **ROBUST-ITER-1 (Low / Надёжность):** В `load-order.ts:60` обход зависимостей `manifest.dependencies` выполняется напрямую в `for..of` без защитного fallback `?? []` (в отличие от `manifest.optionalDependencies ?? []` в строке 70). При передаче манифеста с отсутствующим или `null` свойством `dependencies` функция выбрасывает необработанный `TypeError` вместо возврата `Result` с ошибкой валидации.
4. **TEST-BROWSER-GAP-1 (Low / Покрытие тестами):** Для нового файла `packages/contracts/src/index.browser.ts` отсутствуют тесты, подтверждающие корректность браузерных экспортов и отсутствие нежелательных зависимостей.
5. **PERF-REDUNDANT-SORT-1 (Info / Качество кода):** В строках 103–105 выполняется избыточная сортировка массива `nextBatch` непосредственно перед вставкой в очередь `ready`, которая следом сортируется целиком тем же компаратором.

По остальным обязательным критериям аудита (деньги/количества, изоляция арендаторов, SQL, секреты, локали ru/en, вакуумные тесты) нарушений не обнаружено: алгоритм строго придерживается целочисленной логики, не отражает непроверенный ввод и покрыт мутационно-устойчивыми тестами.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  В изменённых файлах диапазона (`load-order.ts`, `BlockContract.ts`, `package.json`) финансовые типы (`Money`, `MoneyTransport`, `bigint` минорные единицы) не затрагиваются.
  Индексы `indexById` и степени вершин `indegree` являются целочисленными дискретными счётчиками структуры графа (0, 1, 2...). Операции с плавающей точкой (`number` для денежных сумм, `parseFloat`, `toFixed`) отсутствуют.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты:** Дифф не содержит токенов, ключей доступа, паролей или конфигурационных секретов.
  2. **SQL и инъекции:** Дифф не содержит SQL-запросов и не взаимодействует с базой данных.
  3. **Изоляция арендаторов / RLS:** Логика сортировки графа модулей является чистой функцией, не привязанной к сессиям пользователей или мультитенантным контекстам.
  4. **Отражение непроверенного ввода (Reflection of untrusted input):**
     Функция формирования ошибок валидации:
     ```ts
     function validationErr(field: string, reason: string): Result<string[], ValidationError> {
       return err(new ValidationError({ field, reason }));
     }
     ```
     Возвращает только статические литералы:
     - `field: 'id', reason: 'duplicate_module_id'`
     - `field: 'dependencies', reason: 'missing_dependency'`
     - `field: 'dependencies', reason: 'dependency_cycle'`
     Сырой ввод (идентификаторы модулей, имена манифестов, потенциально инъецированные строки) не интерполируется в тело ошибки, что предотвращает XSS и Reflection-атаки.
  5. **Prototype Safety:**
     Хранилища узлов и связей графа реализованы на `Map<string, BlockManifest>` и `Map<string, Set<string>>`. Обращение к ключам вида `'__proto__'`, `'constructor'`, `'toString'` безопасно и не задевает прототип `Object.prototype`.

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  В коде отсутствуют пользовательские строковые литералы UI, даты, время или вызовы API, зависящие от локали или таймзоны хоста (`Date`, `Intl`, `toLocalDate`).

---

## 5. Архитектурный анализ и детальные находки

### EXPORT-BROWSER-DRIFT-1. Рассинхронизация типов TypeScript и браузерного рантайма (`resolveModuleLoadOrder` отсутствует в `index.browser.ts`)

1. **Суть:**
   В `packages/contracts/package.json` сконфигурированы экспорты:
   ```json
   "main": "./src/index.ts",
   "types": "./src/index.ts",
   "exports": {
     ".": {
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   В `packages/contracts/src/index.ts` (Node-таргет) экспортируется резолвер:
   ```ts
   export { resolveModuleLoadOrder } from './load-order.js';
   ```
   В `packages/contracts/src/index.browser.ts` (Browser-таргет) функция `resolveModuleLoadOrder` намеренно опущена.
   При этом общее поле `"types"` пакета и `"types"` внутри `exports["."]` указывают на `./src/index.ts`.

2. **Файл:строка:**
   - `packages/contracts/package.json:8-14`
   - `packages/contracts/src/index.browser.ts:1-14`
   - `packages/contracts/src/index.ts:14`

3. **Сценарий отказа:**
   - Разработчик клиентского приложения (например, веб-оболочки `apps/admin` или браузерного конструктора расширений/плагинов согласно Foundation Build Plan §2/§5) импортирует функцию вычисления порядка загрузки модулей:
     ```ts
     import { resolveModuleLoadOrder } from '@krona/contracts';
     ```
   - Запускается проверка типов: `tsc` / `npm run typecheck`. Компилятор TypeScript читает `"types": "./src/index.ts"`. Экспорт присутствует, проверка завершается с кодом 0 (ошибок нет).
   - Запускается сборка фронтенда `vite build` (или запуск в браузере): сборщик активирует условие `"browser"` и подключает `src/index.browser.ts`.
   - Сборка или рантайм падает:
     `SyntaxError: The requested module '@krona/contracts' does not provide an export named 'resolveModuleLoadOrder'`.
   - **Корневая причина:** Исполнитель создал `index.browser.ts` как временный обход (workaround) того факта, что `packages/contracts/src/load-order.ts` импортирует `@krona/core`, чей верхнеуровневый `index.ts` тянет `node:crypto` (через `ulid.ts`). Сама функция `resolveModuleLoadOrder` является 100% чистым TS-алгоритмом графов и не содержит Node-специфичного рантайма. Искусственное вырезание её из браузера породило рассинхронизацию типов и рантайма.

4. **Уверенность:** подтверждено.

5. **Severity:** Medium.

6. **Рекомендация:**
   - Если функция предназначена в том числе для браузерного клиента: изолировать импорт базовых типов `Result`/`ValidationError` в `@krona/core` (например, через субпуть `@krona/core/result`, `@krona/core/errors` либо добавить `browser`-экспорт в сам `@krona/core`, не подтягивающий `node:crypto`), после чего вернуть `export { resolveModuleLoadOrder } from './load-order.js'` в `index.browser.ts`.
   - Если функция строго server-only: типизация для браузера должна быть выделена отдельно (например, отдельный `index.browser.d.ts`), либо функция должна экспортироваться из отдельного субпути (`@krona/contracts/load-order` или `@krona/contracts/node`).

---

### EXPORT-MAP-ORDER-1. Нарушение спецификации порядка ключей в `exports` (`package.json`)

1. **Суть:**
   В объекте `exports["."]` в `packages/contracts/package.json`:
   ```json
   "exports": {
     ".": {
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   Ключ `"types"` расположен на последней позиции (после `"browser"` и `"import"`).

2. **Файл:строка:**
   - `packages/contracts/package.json:9-13`

3. **Сценарий отказа:**
   - В соответствии со спецификацией Node.js и официальной документацией TypeScript (*TypeScript Handbook: "The 'types' condition should always come first in 'exports'"*), резолверы условий обходят ключи объекта строго по порядку их объявления (first matching condition wins).
   - Инструменты, поддерживающие условие `browser` (например, bundler-резолверы TypeScript 5.x с `moduleResolution: "bundler"`, esbuild, Webpack), при анализе `.` встречают ключ `"browser"` раньше ключа `"types"` и могут трактовать модуль как JavaScript без декларации типов, выдавая предупреждения `Could not find a declaration file for module '@krona/contracts'`.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Переместить ключ `"types"` на первое место в секции `exports`:
   ```json
   "exports": {
     ".": {
       "types": "./src/index.ts",
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts"
     }
   }
   ```

---

### ROBUST-ITER-1. Риск необработанного исключения при отсутствии поля `dependencies`

1. **Суть:**
   В `packages/contracts/src/load-order.ts:60`:
   ```ts
   for (const dep of manifest.dependencies) {
   ```
   В отличие от строки 70:
   ```ts
   const optionals = manifest.optionalDependencies ?? [];
   ```
   поле `manifest.dependencies` не защищено оператором безопасного доступа или проверкой `Array.isArray`.

2. **Файл:строка:**
   - `packages/contracts/src/load-order.ts:60`

3. **Сценарий отказа:**
   - В рантайме манифесты могут загружаться из внешних JSON-файлов модулей или поступать от сторонних плагинов без предварительного прогона через строгий валидатор схем (например, `{ id: "ru.krona.test", name: "Test" } as BlockManifest`).
   - При вызове `resolveModuleLoadOrder([manifestWithoutDeps])` выполнение аварийно прерывается:
     `TypeError: manifest.dependencies is not iterable` (или `Cannot read properties of undefined (reading Symbol(Symbol.iterator))`).
   - Это нарушает контрактное требование задачи: *«Без throw — только Result»*.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Использовать безопасную нормализацию массива перед итерацией:
   ```ts
   const hardDeps = Array.isArray(manifest.dependencies) ? manifest.dependencies : [];
   for (const dep of hardDeps) { ... }
   ```

---

### TEST-BROWSER-GAP-1. Отсутствие тестов для точки входа `index.browser.ts`

1. **Суть:**
   В рамках ревизии был добавлен новый файл `packages/contracts/src/index.browser.ts`.
   Однако в директории `packages/contracts/tests/` нет ни одного теста, импортирующего или валидирующего браузерный энтрипоинт.

2. **Файл:строка:**
   - `packages/contracts/src/index.browser.ts:1-14`
   - `packages/contracts/tests/`

3. **Сценарий отказа:**
   - Будущие изменения в типах или сервисах (`BlockContract.ts`, `ProjectsService.ts` и др.) могут случайно привнести несовместимые с браузером зависимости в `index.browser.ts`. Тестовый люкс пропустит эту регрессию, так как тестирует только `src/index.ts` и `src/load-order.ts`.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Добавить модульный смоук-тест `packages/contracts/tests/index.browser.test.ts`, проверяющий экспорт всех ключевых контрактов из браузерного входа.

---

### PERF-REDUNDANT-SORT-1. Избыточная сортировка промежуточного массива `nextBatch`

1. **Суть:**
   В `packages/contracts/src/load-order.ts:103-105`:
   ```ts
   nextBatch.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));
   ready.push(...nextBatch);
   ready.sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));
   ```
   Массив `nextBatch` сортируется компаратором `indexById`, затем элементы добавляются в конец `ready`, после чего весь `ready` сортируется тем же самым компаратором.

2. **Файл:строка:**
   - `packages/contracts/src/load-order.ts:103-105`

3. **Сценарий отказа:**
   Функционального отказа нет. Это алгоритмическая избыточность (overhead): сортировка `nextBatch` в строке 103 не имеет эффекта, так как строка 105 полностью пересортировывает объединённый массив `ready`.

4. **Уверенность:** подтверждено.

5. **Severity:** Info.

6. **Рекомендация:**
   Удалить строку 103 (`nextBatch.sort(...)`).

---

## 6. Регрессии и вакуумные тесты (Regression & Test Integrity)

- **Статус:** Проверено, чисто.
- **Анализ тестового люкса `packages/contracts/tests/load-order.test.ts`:**
  1. **Вакуумные тесты:** В файле тестов отсутствуют конструкции `it.skip`, `describe.skip`, `it.todo`, `it.fails`, `xit`, `xdescribe`.
  2. **Полнота проверок:**
     - Хелпер `assertOk` проверяет истинность `isOk(result)` и строгое равенство результирующего массива `expect(result.value).toEqual(expected)`.
     - Хелпер `assertValidationError` проверяет `isErr(result)`, соответствие классу `ValidationError`, код `'VALIDATION_ERROR'`, а также соответствие полей `field` и `reason`.
     - Проверяется отсутствие лишних полей в объекте ошибки (`expect(keys.every((k) => k === 'field' || k === 'reason')).toBe(true)`).
  3. **Мутационная устойчивость:**
     - Протестированы пустой набор (`ok([])`), цепочки зависимостей, перестановка входного порядка, опциональные зависимости (наличие и отсутствие), циклические зависимости (жёсткие и через опциональные), дубликаты `id`, детерминированность порядка.

---

## 7. Сводная таблица находок

| ID | Область | Severity | Уверенность | Описание |
|---|---|---|---|---|
| `EXPORT-BROWSER-DRIFT-1` | Контракты / Модули | Medium | Подтверждено | Рассинхронизация типов TS и бандлера из-за отсутствия `resolveModuleLoadOrder` в `index.browser.ts` |
| `EXPORT-MAP-ORDER-1` | Конфигурация / Сборка | Low | Подтверждено | Нарушение порядка условия `"types"` в `exports["."]` пакета `packages/contracts` |
| `ROBUST-ITER-1` | Надёжность рантайма | Low | Подтверждено | Потенциальный `TypeError` при обходе `manifest.dependencies` без защитного фоллбека |
| `TEST-BROWSER-GAP-1` | Качество тестов | Low | Подтверждено | Отсутствие тестов на новый файл `index.browser.ts` |
| `PERF-REDUNDANT-SORT-1` | Оптимизация | Info | Подтверждено | Избыточный вызов `sort` для `nextBatch` перед объединением и повторным `sort(ready)` |
