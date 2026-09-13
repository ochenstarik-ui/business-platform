# Пост-мерж аудит: 15f02b53 (agy-analitiks)

- **Диапазон аудита:** `013ab5a2c10d21fea4b81a8080cde48508ddacb0..15f02b5389e3aa2fe0dc15756239c17df8147843`
- **Короткий SHA:** `15f02b53`
- **Merge commits в диапазоне:**
  - `15f02b5` (#210) Merge pull request 'feat(config): validateSettingsValues (FND-CFG-2)' from pair2/settings-values into main
- **Затронутые файлы с кодом/контрактами:**
  - `agents/pair2/done/FND-CFG-2-validate-settings-values.md`
  - `packages/config/src/index.ts`
  - `packages/config/src/settings-values.ts`
  - `packages/config/tests/settings-values.test.ts`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В аудитном диапазоне влита реализация валидации пользовательских настроек `validateSettingsValues` (`packages/config/src/settings-values.ts`, задача FND-CFG-2 / `docs/FOUNDATION-BUILD-PLAN.md` §2 Configuration Engine рантайм, пункт 5) на базе контракта `Result` и класса `ValidationError` из `@krona/core`. Функция проверяет переданный тенантом объект значений на соответствие нормализованному дескриптору схемы `NormalizedSettingsSchema` (`packages/config/src/settings-schema.ts`), гарантирует prototype-safety, проверяет типы всех полей (`text`, `integer`, `money`, `boolean`, `date`, `datetime`, `select`, `multiselect`, `json`), запрещает неизвестные ключи и нормализует результат без мутации входных данных.

По результатам независимого анализа изменённого кода выявлены следующие дефекты и замечания:

1. **OPTIONAL-BOOLEAN-UNDEFINED-REJECTED (Medium / Логический дефект):** Асимметрия и ошибка обработки опциональных полей. Если опциональное поле типа `boolean` (`required: false`) передано со значением `undefined` (например, `{ opt_bool: undefined }`), функция возвращает ошибку `{ field: 'opt_bool', reason: 'invalid_value' }`, тогда как для всех остальных 8 типов полей значение `undefined` корректно игнорируется и пропускается. Кроме того, для обязательного поля (`required: true`) значение `undefined` для `boolean` возвращает `invalid_value` вместо согласованного `required`.
2. **EXPORT-BROWSER-DRIFT-3 (Medium / Рассинхронизация контракта бандлера):** Повторение паттерна дефектов из аудитов `55d02c06` и `5b3fb97d`. Функция `validateSettingsValues` добавлена в `packages/config/src/index.ts` (Node-экспорт), а `"types"` в `package.json` указывает на общий `src/index.ts`. При этом из `packages/config/src/index.browser.ts` функция исключена. В клиентских SPA-приложениях (`apps/admin`, `packages/ui` при валидации форм настроек в браузере) код успешно проходит тайпчек `tsc`, но падает при бандлинге Vite или в рантайме браузера с ошибкой отсутствия экспорта.
3. **MULTI-GROUP-KEY-SHADOWING (Low / Теневое переопределение ключей):** В `packages/config/src/settings-schema.ts` валидация уникальности ключей полей выполняется только в пределах одной группы. Если дескриптор содержит поле с одинаковым `key` в разных группах (например, в группе 1 `required: false`, а в группе 2 `required: true` или другой тип), `validateSettingsValues` кэширует только первое вхождение через `!fieldMap.has(field.key)` и молча отбрасывает требования второй группы.
4. **VACUUM-ERROR-MASKING (Low / Вакуумное маскирование исключений):** Тело функции полностью обёрнуто в недифференцированный `try { ... } catch { return err(new ValidationError({ field: 'values', reason: 'invalid_type' })); }`. Любая внутренняя ошибка выполнения (включая передачу невалидной структуры `schema`) маскируется под ошибку клиентского поля `values` (`invalid_type`), скрывая истинную причину сбоя.
5. **NAIVE-DATETIME-TIMEZONE-AMBIGUITY (Info / Риск локали хоста):** Регулярное выражение `DATETIME_REGEX` делает суффикс часового пояса опциональным `(Z|[+-]\d{2}(:?\d{2})?)?`. Строки без таймзоны (`2026-09-12T10:00:00`) принимаются валидатором, но при последующем парсинге в потребителях через `new Date(...)` будут интерпретироваться в системном часовом поясе сервера, что нарушает инвариант независимости от пояса хоста.

По обязательным критериям безопасности (деньги/количества, SQL, изоляция арендаторов, секреты, отражение сырого ввода) реализация выполнена чисто: финансовые величины строго валидируются строковыми регекспами минорных единиц без `Number`/`parseFloat`, ошибки строго параметризованы статическими токенами, прототипные цепочки изолированы.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Строгая валидация минорных единиц:**
     Поля типа `money` валидируются исключительно по регулярному выражению:
     ```ts
     const MONEY_REGEX = /^\d+$/;
     ...
     case 'money': {
       if (typeof val !== 'string' || !MONEY_REGEX.test(val)) {
         return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
       }
     ```
     Поля типа `integer`:
     ```ts
     const INTEGER_REGEX = /^-?\d+$/;
     ...
     case 'integer': {
       if (typeof val !== 'string' || !INTEGER_REGEX.test(val)) {
         return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
       }
     ```
  2. **Отсутствие операций с плавающей точкой:**
     В модуле полностью отсутствуют вызовы `Number()`, `parseFloat()`, `parseInt()`, `.toFixed()`, математические операторы `+`, `-`, `*`, `/`.
  3. **Сохранение произвольной точности:**
     Значения сохраняются в нормализованной структуре `values` в виде исходных строк (`string`). Покрыто тестом `accepts arbitrarily large integer strings without precision loss` (значения порядка `900719925474099312345678901234567890`, превышающие `Number.MAX_SAFE_INTEGER`, не теряют разряды).
  4. Отрицательные значения и десятичные дроби для `money` гарантированно отклоняются (`invalid_value`).

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** В изменённых файлах отсутствуют токены, пароли, ключи доступа и приватные данные.
  2. **SQL-инъекции:** Модуль является чистой логикой валидации структур в памяти и не взаимодействует с базой данных.
  3. **Изоляция арендаторов / RLS:** Функция `validateSettingsValues` детерминирована, не имеет глобального разделяемого состояния и не кэширует контексты тенантов.
  4. **Отражение непроверенного ввода (Untrusted Input Reflection):**
     Тщательно проверены все точки создания `ValidationError`:
     - `values: invalid_type` (строки 46, 50, 237);
     - `<key>: unknown_key` (строка 67);
     - `<field.key>: required` (строки 77, 86);
     - `<field.key>: invalid_value` (строки 95, 98, 111, 124, 137, 150, 163, 230);
     - `<field.key>: value_not_in_options` (строки 177, 190, 197);
     - `<field.key>: invalid_json` (строки 213, 218).
     Ни в одной ветке пользовательский ввод или значение настройки не интерполируются в `message` или `details`. Объект `details` содержит только `{ field, reason }`. Покрыто тестом `does not leak raw sensitive values into error details`.
  5. **Prototype Safety:**
     - Проверка свойств объекта `input` выполняется через собственный хелпер `hasOwn` (`Object.prototype.hasOwnProperty.call(obj, prop)`), исключающий чтение свойств из цепочки прототипов.
     - Проход по входным ключам выполняется через `Object.keys(input)`.
     - Запись свойств в результирующий объект `values` производится через `Object.defineProperty(values, field.key, { value, enumerable: true, writable: true, configurable: true })`, что предотвращает прототипное загрязнение при наличии ключа `__proto__`.
     - Для `multiselect` выполняется поверхностное копирование массива `[...val]`, защищающее входные структуры от мутаций.

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено (с замечанием по ISO datetime).
- **Анализ:**
  1. **Коды ошибок:** Применяются машиночитаемые токены (`invalid_type`, `unknown_key`, `required`, `invalid_value`, `value_not_in_options`, `invalid_json`). UI-сообщения отсутствуют.
  2. **Зависимость от часового пояса:**
     Регулярное выражение `DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/` допускает дату-время без явного смещения часового пояса (см. находку `NAIVE-DATETIME-TIMEZONE-AMBIGUITY`).

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Замечания по охвату и фиктивным тестам.
- **Анализ:**
  1. **Отсутствие пропущенных тестов:** `skip`, `todo`, `it.fails` в `settings-values.test.ts` отсутствуют (все 42 теста выполняются).
  2. **Дефект теста boolean (Тест маскирует баг реализации):**
     В `packages/config/tests/settings-values.test.ts` строка 308:
     ```ts
     for (const bad of ['true', 'false', '1', '0', 1, 0, null, undefined, {}, []]) {
       const err = expectError(validateSettingsValues(boolSchema, { b: bad }));
       ...
       expect(details.reason).toBe('invalid_value');
     }
     ```
     Тест проверял только схему с `required: true` и ожидал для `undefined` ошибку `invalid_value` вместо `required`. Разработчик, чтобы удовлетворить этот некорректный тест, добавил исключение `if (field.type !== 'boolean')` в блоке проверки `val === undefined`, что сломало обработку `undefined` для опциональных булевых полей (`required: false`).
  3. **Пробел тестирования энтрипоинтов:**
     Тесты импортируют функцию из `../src/index.js`, игнорируя публичный корень `@krona/config` и браузерный энтрипоинт `index.browser.ts`.

---

## 6. Детальные находки

### OPTIONAL-BOOLEAN-UNDEFINED-REJECTED. Отклонение опционального boolean со значением `undefined`

- **Файл:** `packages/config/src/settings-values.ts:83-90`, `packages/config/src/settings-values.ts:135-138`
- **Severity:** Medium
- **Уверенность:** Подтверждено (воспроизведено верификационным сценарием)

1. **Суть:**
   В цикле валидации полей реализована специальная обработка `val === undefined`:
   ```ts
   82: const val = input[field.key];
   83: if (val === undefined) {
   84:   if (field.type !== 'boolean') {
   85:     if (field.required) {
   86:       return err(new ValidationError({ field: field.key, reason: 'required' }));
   87:     }
   88:     continue;
   89:   }
   90: }
   ```
   Если `field.type === 'boolean'`, условие `field.type !== 'boolean'` ложно. В результате:
   - При `field.required: false` переход `continue` **не срабатывает**!
   - Исполнение проваливается в `case 'boolean'`:
     ```ts
     135: case 'boolean': {
     136:   if (typeof val !== 'boolean') {
     137:     return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
     138:   }
     ```
   - Так как `typeof undefined === 'undefined'`, валидатор возвращает ошибку `invalid_value`.

2. **Сценарий отказа:**
   - **Конфигурация:** В схеме модуля зарегистрирована опциональная настройка: `{ key: 'dark_mode', type: 'boolean', label: 'Dark Mode', required: false }`.
   - **Входные данные:** Клиентская форма/API отправляет объект, в котором невыбранная опциональная настройка сериализована как `undefined`:
     ```ts
     validateSettingsValues(schema, { dark_mode: undefined });
     ```
   - **Ожидаемый результат:** `ok({ values: {} })` — опциональное поле без значения пропускается (точно так же, как если бы ключ отсутствовал вовсе или как для опциональных полей типов `text`, `integer`, `select` и др.).
   - **Фактический результат:** `err(ValidationError { field: 'dark_mode', reason: 'invalid_value' })`. Валидация падает.
   - **Дополнительно:** Для обязательного поля (`required: true`) при значении `undefined` для `boolean` возвращается `reason: 'invalid_value'`, тогда как для всех остальных типов возвращается согласованное `reason: 'required'`.

3. **Рекомендация:**
   Устранить дискриминацию `boolean` в блоке проверки `undefined`:
   ```ts
   if (val === undefined) {
     if (field.required) {
       return err(new ValidationError({ field: field.key, reason: 'required' }));
     }
     continue;
   }
   ```
   В тестах скорректировать проверку: `undefined` для обязательного поля должен ожидать `reason: 'required'`, а для опционального — успешно пропускаться.

---

### EXPORT-BROWSER-DRIFT-3. Отсутствие экспорта `validateSettingsValues` в браузерном энтрипоинте

- **Файл:** `packages/config/src/index.browser.ts:1-13`, `packages/config/package.json:9-14`, `packages/config/src/index.ts:25`
- **Severity:** Medium
- **Уверенность:** Подтверждено

1. **Суть:**
   В `packages/config/package.json` настроена условная маршрутизация экспортов:
   ```json
   "exports": {
     ".": {
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```
   Экспорт `validateSettingsValues` добавлен только в `packages/config/src/index.ts`.
   Поскольку декларация типов пакета `"types"` указывает на `src/index.ts`, компилятор TypeScript (`tsc`) в любых приложениях монорепозитория (включая SPA `apps/admin`) считает функцию экспортированной из `@krona/config`.
   Однако при сборке клиентских бандлов через Vite/Rollup выбирается поле `browser` (`src/index.browser.ts`), где `validateSettingsValues` и `normalizeSettingsSchema` отсутствуют.

2. **Сценарий отказа:**
   - Разработчик админки или UI-компонента настроек импортирует валидатор:
     ```ts
     import { validateSettingsValues } from '@krona/config';
     ```
   - Команда `npm run typecheck` проходит успешно (зелёный CI).
   - При запуске `npm run dev` в `apps/admin` или сборке Vite приложение падает:
     ```
     SyntaxError: The requested module '@krona/config' does not provide an export named 'validateSettingsValues'
     ```

3. **Замечание к архитектурной аргументации:**
   В отчёте исполнителя указано: «серверный, так как импортирует `@krona/core`». Однако `@krona/core` не содержит платформо-зависимых Node.js модулей (`fs`, `net`, `crypto` и т.д.) и является 100% изоморфной библиотекой типов и утилит (`Result`, `ValidationError`). Сама функция `validateSettingsValues` является чистой функцией без системных вызовов и полностью готова к использованию в браузерных формах настроек.

4. **Рекомендация:**
   Добавить реэкспорт `settings-schema.js` и `settings-values.js` в `packages/config/src/index.browser.ts`, либо вынести серверные валидаторы в отдельный подпуть экспорта (`@krona/config/server`) с раздельными типами, чтобы избежать рассинхронизации TypeScript типов и бандлера.

---

### MULTI-GROUP-KEY-SHADOWING. Некорректная обработка повторяющихся ключей в разных группах схемы

- **Файл:** `packages/config/src/settings-values.ts:57-59`, `packages/config/src/settings-schema.ts:106-136`
- **Severity:** Low
- **Уверенность:** Подтверждено

1. **Суть:**
   В `normalizeSettingsSchema` проверка уникальности ключей полей выполняется локально внутри каждой группы (`seenFieldKeys = new Set()`). Схема, содержащая одинаковый `key` в разных группах, признаётся валидной:
   ```ts
   groups: [
     { key: 'g1', fields: [{ key: 'feature', type: 'text', required: false }] },
     { key: 'g2', fields: [{ key: 'feature', type: 'boolean', required: true }] }
   ]
   ```
   В `validateSettingsValues` при формировании карты `fieldMap` дубликаты из последующих групп молча игнорируются:
   ```ts
   if (isPlainObject(field) && typeof field.key === 'string' && !fieldMap.has(field.key)) {
     fieldMap.set(field.key, field);
   }
   ```
   В результате требования поля из группы `g2` (`required: true`, тип `boolean`) полностью теряются. Объект `{}` признаётся валидным, а передача строкового значения принимается вопреки ожиданиям группы `g2`.

2. **Сценарий отказа:**
   - Модуль описывает схему с несколькими вкладками/группами, где случайно или ошибочно продублирован идентификатор настройки с разными типами или признаками обязательности.
   - Схема успешно проходит нормализацию (`normalizeSettingsSchema`).
   - `validateSettingsValues` валидирует значение только по правилам первой группы, игнорируя валидацию для второй группы.

3. **Рекомендация:**
   Либо запретить дубликаты ключей полей между всеми группами на уровне `normalizeSettingsSchema` (проверять глобальный `Set<string>`), либо в `validateSettingsValues` возвращать ошибку валидации схемы при обнаружении коллизии ключей между группами.

---

### VACUUM-ERROR-MASKING. Маскирование внутренних ошибок в недифференцированном блоке catch

- **Файл:** `packages/config/src/settings-values.ts:44`, `packages/config/src/settings-values.ts:236-238`
- **Severity:** Low
- **Уверенность:** Подозрение

1. **Суть:**
   Вся логика функции обёрнута в широкий `try..catch`:
   ```ts
   export function validateSettingsValues(...) {
     try {
       ...
     } catch {
       return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
     }
   }
   ```
   Требование задачи гласит: «Возвращать первую ошибку. Без throw — только Result».
   Однако данный блок перехватывает любые непредвиденные рантайм-исключения (`TypeError`, повреждённые геттеры в `schema` и т.д.) и возвращает ошибку с текстом `{ field: 'values', reason: 'invalid_type' }`.
   Это создаёт ложное впечатление, что пользователь передал неверный тип входного аргумента `values`, хотя ошибка могла произойти внутри логики валидатора или из-за некорректно сформированной схемы `schema`.

2. **Рекомендация:**
   Исключить широкий `try..catch` вокруг всей функции либо перехватывать только ожидаемые ошибки парсинга, логируя неожиданные программные сбои.

---

### NAIVE-DATETIME-TIMEZONE-AMBIGUITY. Допуск строк даты-времени без указания часового пояса

- **Файл:** `packages/config/src/settings-values.ts:20`
- **Severity:** Info
- **Уверенность:** Подозрение

1. **Суть:**
   Регулярное выражение для типа `datetime`:
   ```ts
   const DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;
   ```
   Группа часового пояса `(Z|[+-]\d{2}(:?\d{2})?)?` является опциональной.
   Строка вида `'2026-09-12T15:30:00'` успешно проходит валидацию. Однако стандарт ISO 8601 без смещения обозначает локальное время. При последующей обработке такой строки в сервисах платформы вызов `new Date('2026-09-12T15:30:00')` вернёт разное абсолютное время в зависимости от того, в каком часовом поясе запущен контейнер Node.js (UTC, MSK и т.д.).

2. **Рекомендация:**
   В требованиях платформы к временным меткам зафиксировать обязательное указание суффикса UTC (`Z`) или явного смещения (`+03:00`).

---

## 7. Сводная таблица находок

| ID | Название | Файл:Строка | Severity | Уверенность |
|---|---|---|---|---|
| `OPTIONAL-BOOLEAN-UNDEFINED-REJECTED` | Отклонение опционального boolean со значением `undefined` | `packages/config/src/settings-values.ts:83-90` | Medium | Подтверждено |
| `EXPORT-BROWSER-DRIFT-3` | Отсутствие экспорта в браузерной точке входа `index.browser.ts` | `packages/config/src/index.browser.ts:1-13` | Medium | Подтверждено |
| `MULTI-GROUP-KEY-SHADOWING` | Молчаливое вытеснение дублирующихся ключей между группами | `packages/config/src/settings-values.ts:57-59` | Low | Подтверждено |
| `VACUUM-ERROR-MASKING` | Вакуумное маскирование неожиданных ошибок через `catch` | `packages/config/src/settings-values.ts:236-238` | Low | Подозрение |
| `NAIVE-DATETIME-TIMEZONE-AMBIGUITY` | Допуск naive datetime без часового пояса | `packages/config/src/settings-values.ts:20` | Info | Подозрение |
