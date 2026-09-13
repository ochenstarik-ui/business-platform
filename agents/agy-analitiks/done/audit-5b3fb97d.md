# Пост-мерж аудит: 5b3fb97d (agy-analitiks)

- **Диапазон аудита:** `55d02c0636d97591b7d4e86f92cb46124a1238f5..5b3fb97da24ff2a027cdc615801208674caf8539`
- **Короткий SHA:** `5b3fb97d`
- **Merge commits в диапазоне:**
  - `5b3fb97` (#208) Merge pull request 'feat(contracts): validateBlockManifest (FND-CONTRACT-2)' from grok/validate-manifest into main
- **Затронутые файлы с кодом/контрактами:**
  - `VALIDATION-REPORT.md`
  - `agents/grok/done/FND-CONTRACT-2-validate-manifest.md`
  - `packages/contracts/src/index.browser.ts`
  - `packages/contracts/src/index.ts`
  - `packages/contracts/src/validate-manifest.ts`
  - `packages/contracts/tests/validate-manifest.test.ts`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В аудитном диапазоне влита реализация первой рантайм-валидации манифеста блока `validateBlockManifest` (`packages/contracts/src/validate-manifest.ts`, задача FND-CONTRACT-2 / `docs/FOUNDATION-BUILD-PLAN.md` §2 Module Loader) на базе типов `Result` и `ValidationError` из `@krona/core`. Функция проверяет структуру переданного `unknown` значения на соответствие контракту `BlockManifest` (`packages/contracts/src/BlockContract.ts`), включая формат идентификатора reverse-DNS (`ru.krona.<segment>`), обязательные поля и массивы строк, опциональные массивы, соответствие `configurableEntities ⊆ entities`, а также структуру и уникальность `promoteTargets`.

В ходе доработки приёмки исполнителем также была изменена комментарийная шапка браузерного энтрипоинта `packages/contracts/src/index.browser.ts`, где функция `validateBlockManifest` была классифицирована как «server-only» и исключена из браузерного бандла.

По результатам независимого анализа изменённого кода выявлены следующие замечания:

1. **EXPORT-BROWSER-DRIFT-2 (Medium / Рассинхронизация контракта):** Повторение дефекта из аудита `55d02c06`. Функция `validateBlockManifest` добавлена в `packages/contracts/src/index.ts` (Node-энтрипоинт), но полностью исключена из `packages/contracts/src/index.browser.ts`. При этом `"types"` в `package.json` указывает на общий `src/index.ts`. В результате клиентские приложения (например, `apps/admin` при валидации манифестов подключаемых плагинов в браузере) успешно проходят компиляцию типов TypeScript (`tsc`), но падают при сборке Vite или в рантайме браузера с ошибкой отсутствия именованного экспорта. Сама функция `validateBlockManifest` является 100% чистой логикой валидации и не содержит Node-специфичного кода.
2. **VALIDATOR-OPTIONAL-UNDEFINED-1 (Low / Ошибка обработки опциональных полей):** В хелперах `readOptionalStringArray` и `readPromoteTargets` проверка наличия поля выполняется через `!hasOwn(obj, field)`. Если валидируемый объект содержит опциональное свойство со значением `undefined` (например, `{ ...base, optionalDependencies: undefined }` или при инициализации деструктурированием), `hasOwn` возвращает `true`, после чего проверка `!Array.isArray(undefined)` отклоняет объект с ошибкой `invalid_type`. Это нарушает семантику TypeScript-интерфейса `BlockManifest`, в котором опциональные поля допускают значение `undefined`.
3. **SCHEMA-COVERAGE-GAP-1 (Low / Неполная валидация схемы контракта):** В типе `BlockManifest` (`BlockContract.ts`) определены поля `version?: string`, `apiPrefix?: string`, `routes?: string[]`, `settingsSchema?: SettingsSchema | string`, `uiExtensions?: UiExtension[]`. Функция `validateBlockManifest` полностью игнорирует эти поля и не выполняет даже базовую проверку их типов. Передача объекта с неверными типами (например, `apiPrefix: 123` или `routes: 'invalid'`) возвращает `ok(input as BlockManifest)`, что может приводить к падению последующих подсистем ядра (таких как `matchModuleRoute`).
4. **TEST-IMPORT-BOUNDARY-GAP-1 (Low / Покрытие тестами):** Тесты `packages/contracts/tests/validate-manifest.test.ts` импортируют `validateBlockManifest` напрямую из внутреннего файла `../src/validate-manifest.js`, минуя публичный экспорт пакета. Из-за этого тесты не контролируют корректность экспорта через `package.json` и не выявили отсутствие функции в `index.browser.ts`.
5. **SEMANTIC-DEDUP-ARRAY-1 (Info / Надёжность):** В массивах `dependencies`, `permissions` и `entities` допускаются дублирующиеся элементы (в отличие от `promoteTargets`, где дубликаты строго пресекаются), а также пустые строковые элементы `""` (проверяется только `typeof item === 'string'`).

По обязательным критериям безопасности (деньги/количества, SQL, изоляция арендаторов, секреты, локали ru/en, отражение непроверенного ввода) нарушений не обнаружено: ошибки валидации строго параметризованы статическими строками, сырой ввод изолирован, прототипные цепочки не опрашиваются.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Проверено, чисто.
- **Анализ:**
  В изменённых файлах диапазона (`validate-manifest.ts`, `validate-manifest.test.ts`, `index.ts`, `index.browser.ts`) финансовые сущности (`Money`, `MoneyTransport`, `bigint` минорные единицы, валюты, округления) не используются.
  Операции с плавающей точкой (`number` для денежных величин, `parseFloat`, `toFixed`) отсутствуют.

---

## 3. Безопасность, изоляция арендаторов, SQL и секреты

- **Статус:** Проверено, чисто.
- **Анализ:**
  1. **Секреты в диффе:** Пароли, токены, приватные ключи, API-секреты отсутствуют.
  2. **SQL и инъекции:** Дифф не взаимодействует с базой данных и не формирует SQL-запросов.
  3. **Изоляция арендаторов / RLS:** Функция `validateBlockManifest` является детерминированной чистой функцией парсинга манифеста, не сохраняет состояние и не обращается к контексту тенанта.
  4. **Отражение непроверенного ввода (Reflection of untrusted input):**
     Тщательно проверены все точки создания экземпляров `ValidationError`:
     - `readRequiredString`: `{ field, reason: 'required' | 'invalid_type' }` (строки 36, 40, 43);
     - `readRequiredStringArray`: `{ field, reason: 'required' | 'invalid_type' }` (строки 53, 57, 61);
     - `readOptionalStringArray`: `{ field, reason: 'invalid_type' }` (строки 76, 80);
     - `readPromoteTargets`: `{ field: 'promoteTargets', reason: 'invalid_type' | 'duplicate_promote_target' }` (строки 94, 102, 110, 113, 117);
     - `validateBlockManifest`: `validationErr('manifest', 'invalid_type')`, `validationErr('id', 'invalid_id')`, `validationErr('configurableEntities', 'unknown_configurable_entity')` (строки 133, 141, 175).
     Ни в одной ветке значение входного поля, невалидный символ или пользовательский payload не интерполируются в сообщение или поле `details` ошибки. Объект `details` содержит исключительно `{ field, reason }`. Это гарантирует невозможность XSS, CRLF или утечки чувствительных фрагментов через сообщения об ошибках валидации.
  5. **Prototype Safety:**
     Функция `hasOwn(obj, key)` реализована через безопасный вызов `Object.prototype.hasOwnProperty.call(obj, key)`. Наследуемые свойства от прототипа игнорируются (покрыто тестом `is prototype-safe: inherited keys are ignored as missing`).
     Для проверки дубликатов `promoteTargets` и вхождения `configurableEntities ⊆ entities` используются структуры `Set<string>`, защищённые от prototype pollution.

---

## 4. Локализация и окружение (i18n & Environment)

- **Статус:** Проверено, чисто.
- **Анализ:**
  В коде валидатора отсутствуют пользовательские строковые литералы интерфейса, вызовы `Date`, `Intl`, таймзоно-зависимые методы.
  Коды ошибок представляют собой машиночитаемые программные токены (`required`, `invalid_type`, `invalid_id`, `duplicate_promote_target`, `unknown_configurable_entity`).
  Тестовые фикстуры содержат русскоязычные наименования блоков (`'Коммуникация'`) и кнопок (`'В сделку'`), что соответствует доменным примерам `docs/109-PLATFORM-BLOCK-CONTRACT.md`.

---

## 5. Регрессии и вакуумные тесты (Vacuum Tests & Coverage)

- **Статус:** Замечания по охвату интеграционных границ.
- **Анализ:**
  1. **Отсутствие проглоченных ошибок:** Функция `validateBlockManifest` нигде не использует подавление исключений (`try..catch` с пустым блоком) — все проверки выполняются через строгие гварды типов и возврат `Result.err`.
  2. **Вакуумные тесты:** В `validate-manifest.test.ts` отсутствуют `skip`, `todo`, `it.fails`. Набор состоит из 12 детальных тестов, проверяющих как позитивный сценарий полного манифеста, так и негативные ветки (null, примитивы, пустые строки, неверные типы, regex id, regex promoteTargets, дубликаты таргетов, prototype safety, отсутствие reflected data).
  3. **Пробелы тестирования:**
     - Отсутствует тест на обработку явного `undefined` в опциональных свойствах (см. `VALIDATOR-OPTIONAL-UNDEFINED-1`).
     - Отсутствуют тесты экспорта через входные точки пакета `index.ts` и `index.browser.ts` (см. `TEST-IMPORT-BOUNDARY-GAP-1`).

---

## 6. Архитектурный анализ и детальные находки

### EXPORT-BROWSER-DRIFT-2. Исключение `validateBlockManifest` из браузерного энтрипоинта при экспорте в типах TypeScript

1. **Суть:**
   В `packages/contracts/src/index.ts` добавлен публичный экспорт:
   ```ts
   export { validateBlockManifest } from './validate-manifest.js';
   ```
   Однако в `packages/contracts/src/index.browser.ts` эта функция не экспортируется, а в комментарии указано:
   ```ts
   * Server-only modules (load-order, validate-manifest, etc.) stay on the Node entry.
   ```
   При этом в `packages/contracts/package.json` поле `"types"` ссылается на общий `./src/index.ts`:
   ```json
   "exports": {
     ".": {
       "browser": "./src/index.browser.ts",
       "import": "./src/index.ts",
       "types": "./src/index.ts"
     }
   }
   ```

2. **Файл:строка:**
   - `packages/contracts/src/index.browser.ts:4`
   - `packages/contracts/src/index.ts:15`
   - `packages/contracts/package.json:8-14`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Состояние:** Разработчик клиентского приложения (`apps/admin`, панель управления модулями или мастер установки плагинов в браузере) импортирует функцию валидации манифеста:
     ```ts
     import { validateBlockManifest } from '@krona/contracts';
     ```
   - **Шаг 1 (Typecheck):** Компилятор TypeScript читает декларации из `"types": "./src/index.ts"`. Экспорт присутствует. `tsc --noEmit` завершается без ошибок (Exit code 0).
   - **Шаг 2 (Vite Build / Browser Runtime):** Бандлер Vite при сборке клиентского бандла использует условие `"browser"` и подключает `src/index.browser.ts`.
   - **Результат:** В рантайме браузера или на этапе сборки падает ошибка:
     ```
     SyntaxError: The requested module '@krona/contracts' does not provide an export named 'validateBlockManifest'
     ```
   - **Причина:** Исполнитель классифицировал валидатор как «server-only», хотя `validate-manifest.ts` является абсолютно чистой функцией без системных зависимостей Node.js. Это вызвано тем, что публичный barrel `@krona/core` транзитивно тянет `node:crypto`. Решение проблемы должно решаться изоляцией браузерных экспортов в ядре, а не вырезанием чистых доменных функций из контрактов.

4. **Уверенность:** подтверждено.

5. **Severity:** Medium.

6. **Рекомендация:**
   - В `@krona/core` выделить субпути или браузерно-безопасный энтрипоинт для `Result`, `ValidationError`, `Money`.
   - Экспортировать `validateBlockManifest` и `resolveModuleLoadOrder` в `packages/contracts/src/index.browser.ts`.

---

### VALIDATOR-OPTIONAL-UNDEFINED-1. Ошибка валидации опциональных полей при явной передаче `undefined`

1. **Суть:**
   Хелперы `readOptionalStringArray` и `readPromoteTargets` проверяют отсутствие поля через `!hasOwn(obj, field)`. Если свойство присутствует в объекте с явным значением `undefined`, `hasOwn` возвращает `true`, а последующая проверка `!Array.isArray(value)` возвращает ошибку `invalid_type`.

2. **Файл:строка:**
   - `packages/contracts/src/validate-manifest.ts:71-77`
   - `packages/contracts/src/validate-manifest.ts:89-95`
   - `packages/contracts/src/validate-manifest.ts:169-171`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Вход:** Валидный с точки зрения TypeScript объект манифеста, где опциональные поля явно инициализированы значением `undefined` (стандартное поведение при деструктурировании с дефолтными параметрами `{ optionalDependencies = undefined }`, использовании формбилдеров или маппинге DTO):
     ```ts
     const manifest = {
       id: 'ru.krona.crm',
       name: 'CRM',
       dependencies: ['ru.krona.core'],
       permissions: ['crm:read'],
       entities: ['Deal'],
       optionalDependencies: undefined,
       promoteTargets: undefined,
     };
     ```
   - **Исполнение:**
     1. В строке 71 вызывается `readOptionalStringArray(obj, 'optionalDependencies')`.
     2. `hasOwn(obj, 'optionalDependencies')` возвращает `true`.
     3. `const value = obj['optionalDependencies']` получает значение `undefined`.
     4. Условие `!Array.isArray(undefined)` истинно.
     5. Функция немедленно возвращает `err(new ValidationError({ field: 'optionalDependencies', reason: 'invalid_type' }))`.
   - **Результат:** Валидный манифест неправомерно отклоняется валидатором с ошибкой `invalid_type`.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   В функциях `readOptionalStringArray` и `readPromoteTargets` проверять как отсутствие ключа, так и значение `undefined`:
   ```ts
   if (!hasOwn(obj, field) || obj[field] === undefined) {
     return ok(undefined);
   }
   ```

---

### SCHEMA-COVERAGE-GAP-1. Неполная валидация полей интерфейса `BlockManifest`

1. **Суть:**
   Контракт `BlockManifest` в `BlockContract.ts` объявляет поля:
   ```ts
   version?: string;
   settingsSchema?: SettingsSchema | string;
   promoteTargets?: PromoteTarget[];
   uiExtensions?: UiExtension[];
   apiPrefix?: string;
   routes?: string[];
   ```
   Функция `validateBlockManifest` проверяет только подмножество полей (покрытое требованиями FND-CONTRACT-2), полностью пропуская поля `version`, `apiPrefix`, `routes`, `settingsSchema`, `uiExtensions`. При этом функция приводит валидируемый объект к типу `BlockManifest`:
   ```ts
   return ok(input as BlockManifest);
   ```

2. **Файл:строка:**
   - `packages/contracts/src/validate-manifest.ts:181`
   - `packages/contracts/src/BlockContract.ts:91-113`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Вход:** Манифест с некорректным типом `apiPrefix` или `routes`:
     ```ts
     const input = {
       id: 'ru.krona.billing',
       name: 'Billing',
       dependencies: [],
       permissions: [],
       entities: [],
       apiPrefix: 12345, // число вместо строки
       routes: 'not-an-array', // строка вместо массива строк
     };
     ```
   - **Исполнение:** `validateBlockManifest(input)` успешно завершается и возвращает `ok(input as BlockManifest)`.
   - **Потребление:** Модульный роутер ядра (`apps/api/src/module-route.ts:matchModuleRoute`) принимает `MountedModule` с этим `apiPrefix`. Вспомогательная функция `cleanPrefix(mod.apiPrefix)` ожидает строку, а при проверке дубликатов `seenRawPrefixes.has(mod.apiPrefix)` или вызове методов строк может возникнуть неконсистентное поведение или падение рантайма.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Расширить валидатор проверкой оставшихся опциональных полей манифеста:
   - `version`: опциональная непустая строка;
   - `apiPrefix`: опциональная строка, начинающаяся со слэша;
   - `routes`: опциональный массив строк;
   - `uiExtensions`: опциональный массив объектов слотов.

---

### TEST-IMPORT-BOUNDARY-GAP-1. Тестирование внутреннего файла в обход публичного экспорта пакета

1. **Суть:**
   Файл тестов `packages/contracts/tests/validate-manifest.test.ts` импортирует тестируемую функцию через относительный путь к файлу реализации:
   ```ts
   import { validateBlockManifest } from '../src/validate-manifest.js';
   ```
   вместо импорта из корня пакета `../src/index.js` или `@krona/contracts`.

2. **Файл:строка:**
   - `packages/contracts/tests/validate-manifest.test.ts:4`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - Разработчик или ревьюер запускает тесты `npm test`. Все 12 тестов успешно проходят («зелёный CI»).
   - Однако тесты ничего не знают о том, экспортирована ли функция из пакета, доступна ли она внешним потребителям монорепозитория, и не проверяют рассинхронизацию между Node и Browser версиями энтрипоинтов.

4. **Уверенность:** подтверждено.

5. **Severity:** Low.

6. **Рекомендация:**
   Добавить интеграционные тесты публичного интерфейса пакета, проверяющие соответствие экспортов в `src/index.ts` и `src/index.browser.ts`.

---

### SEMANTIC-DEDUP-ARRAY-1. Допущение дубликатов и пустых строк в массивах манифеста

1. **Суть:**
   Хелперы `readRequiredStringArray` и `readOptionalStringArray` выполняют проверку только `typeof item === 'string'`. В результате массивы `dependencies`, `permissions`, `entities`, `configurableEntities`, `eventsEmitted`, `eventsConsumed` могут содержать:
   - Дубликаты идентификаторов (например, `permissions: ['crm:read', 'crm:read']`);
   - Пустые строки или строки из одних пробелов (`entities: ['', '   ']`).

2. **Файл:строка:**
   - `packages/contracts/src/validate-manifest.ts:48-65`
   - `packages/contracts/src/validate-manifest.ts:67-84`

3. **Сценарий отказа (вход/состояние → неверный результат):**
   - **Вход:** Манифест с `entities: ['Deal', 'Deal', '']`.
   - **Результат:** Валидатор пропускает манифест как валидный. Реестр сущностей платформы получает пустые имена сущностей или дубликаты, что требует повторной фильтрации на последующих стадиях жизненного цикла модуля.

4. **Уверенность:** подтверждено.

5. **Severity:** Info.

6. **Рекомендация:**
   Добавить валидацию непустых строк `isNonEmptyString(item)` для элементов строковых массивов и автоматическую дедупликацию / запрет дублей.

---

## 7. Сводная таблица находок

| ID | Название | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|
| **EXPORT-BROWSER-DRIFT-2** | Рассинхронизация типов и браузерного бандла (`validateBlockManifest` отсутствует в `index.browser.ts`) | `packages/contracts/src/index.browser.ts:4`, `index.ts:15`, `package.json:10` | **Medium** | Подтверждено |
| **VALIDATOR-OPTIONAL-UNDEFINED-1** | Ложное срабатывание `invalid_type` на опциональных полях с явным `undefined` | `packages/contracts/src/validate-manifest.ts:71`, `:89` | **Low** | Подтверждено |
| **SCHEMA-COVERAGE-GAP-1** | Отсутствие проверки полей `version`, `apiPrefix`, `routes`, `uiExtensions`, `settingsSchema` | `packages/contracts/src/validate-manifest.ts:181` | **Low** | Подтверждено |
| **TEST-IMPORT-BOUNDARY-GAP-1** | Тесты импортируют внутренний модуль напрямую, маскируя баги публичного API | `packages/contracts/tests/validate-manifest.test.ts:4` | **Low** | Подтверждено |
| **SEMANTIC-DEDUP-ARRAY-1** | Допущение пустых строк и дубликатов в обязательных массивах | `packages/contracts/src/validate-manifest.ts:59`, `:78` | **Info** | Подтверждено |

---

## 8. Рекомендации для ревьюера (claude)

1. **Решить архитектурный вопрос браузерных экспортов `@krona/core`:**
   Второй мерж подряд исполнитель вынужден искусственно вырезать чистые функции сортировки и валидации из `index.browser.ts`, потому что `@krona/core` не имеет чистого браузерного энтрипоинта и тащит `node:crypto`. Рекомендуется выдать задачу на разделение `@krona/core` (например, `@krona/core/browser` или изоляция `ulid`/`node:crypto`), после чего вернуть `resolveModuleLoadOrder` и `validateBlockManifest` в браузерный энтрипоинт контрактов.
2. **Исправить гвард опциональных полей:**
   Заменить `!hasOwn(obj, field)` на `!hasOwn(obj, field) || obj[field] === undefined` в `readOptionalStringArray` и `readPromoteTargets`.
3. **Дополнить валидацию схемы:**
   Включить проверку типов для остальных полей `BlockManifest` (`version`, `apiPrefix`, `routes`), чтобы исключить попадание некорректных типов в потребители манифестов.
