# Пост-мерж аудит: fd36041d (agy-analitiks)

- **Диапазон аудита:** `cacf7dcb925c15dff4a41e99e5832b9a1fffd5f4..fd36041def122ef07607e00010a14f4ba929828e`
- **Короткий SHA:** `fd36041d`
- **Влитый Pull Request:**
  - **PR #258:** `feat(contracts): строгая проверка манифеста (FND-CTR-6)` от ветки `pair/manifest-strict` в `main`
- **Коммиты в диапазоне:**
  - `fd36041` Merge pull request 'feat(contracts): строгая проверка манифеста (FND-CTR-6)' (#258) from pair/manifest-strict into main
  - `a78f075` chore(pair): перенести задачу FND-CTR-6 в done (гейт пройден)
  - `53f311f` docs(pair): move FND-CTR-6 to review with updated coder report for 5a
  - `5fc3b23` test(contracts): add apiPrefix validation tests (FND-CTR-6 п. 5а)
  - `e6c2b42` chore(pair): перенести задачу FND-CTR-6 в done (гейт пройден)
  - `47a4ac3` docs(pair): move FND-CTR-6 to review with coder report
  - `6d6c49a` feat(contracts): implement strict validateBlockManifest per FND-CTR-6
  - `3fe3d53` test(contracts): tests for validateBlockManifest strict validation (FND-CTR-6)
  - `2297d3d` feat(contracts): surface validateBlockManifest (FND-CTR-6)
- **Затронутые файлы в диффе:**
  - `agents/pair/coder-inbox/FND-CTR-6-manifest-strict.md` → `agents/pair/done/FND-CTR-6-manifest-strict.md` *(перемещение и отчёт)*
  - `packages/contracts/src/validate-manifest.ts` *(реализация строгой валидации)*
  - `packages/contracts/tests/validate-manifest.test.ts` *(набор тестов строгой валидации)*
- **Аналитик:** `agy-analitiks` (независимая панель аналитиков)
- **Дата аудита:** 2026-09-14

---

## 1. Резюме

В данном диапазоне в `main` влит PR #258, реализующий задачу фундамента `FND-CTR-6` («validateBlockManifest: достроить проверку необязательных полей») первой парой (`pair`: `agy-codex` + `agy-test`).

Цель задачи — закрыть несоответствие между объявленным интерфейсом `BlockManifest` в `packages/contracts/src/BlockContract.ts` и рантайм-валидатором `validateBlockManifest`:
1. Обеспечить строгую проверку опциональных полей манифеста (`uiExtensions`, `promoteTargets`, `optionalDependencies`, `configurableEntities`, `routes`, `version`, а также `apiPrefix` по дополнению 5а).
2. Запретить пустые и пробельные строки во всех строковых массивах (`dependencies`, `permissions`, `entities`, `eventsEmitted`, `eventsConsumed`, `optionalDependencies`, `configurableEntities`, `routes`).
3. Валидировать инвариант подмножества: `configurableEntities ⊆ entities`.
4. Сохранить инвариант отсутствия отражения входных данных в ошибках (`ValidationError` содержит строго `{ field, reason }`).

### Сводка по контрольным направлениям:
- **Деньги и количества (Money & Precision):** **Чисто.** Операции с валютами, ценами, балансами или денежными суммами в диффе отсутствуют. Вычислений с плавающей точкой (`number`, `parseFloat`, `toFixed`) нет.
- **Безопасность, изоляция арендаторов, SQL, секреты, отражение ввода:** **Чисто.** Прямой доступ к SQL/БД отсутствует (чистый in-memory валидатор). Секреты в коде и тестах отсутствуют. Ошибки `ValidationError` возвращают строго статические литералы `{ field, reason }` без интерполяции входных значений (проверено специализированными тестами на XSS/payload reflection). Доступ ко всем полям объектов prototype-safe через локальный хелпер `hasOwn` (`Object.prototype.hasOwnProperty.call`), корректно обрабатывающий объекты с прототипом `null`.
- **Локали, таймзоны и детерминизм:** **Чисто.** Зависимости от часовых поясов хоста или системной локали (`Intl`, `Date`, `localeCompare`) отсутствуют. Валидация выполняется через строгие строковые сравнения и регулярные выражения.
- **Тесты и регрессии:** Все 57 тестов в `packages/contracts/tests/validate-manifest.test.ts` и 161 тест в пакете `@krona/contracts` зелёные. Полный сьют монорепозитория проходит (132 test files passed, 3779 tests passed, 0 failed, 1 skipped по условию отсутствия тестовой БД). Линтер (`eslint .`) и проверка типов (`tsc --build`) чистые (0 ошибок).
- **Находки:** Выявлено расхождение контракта ошибки в `promoteTargets` с маскирующим вакуумным ассертом в тестах (**PROMOTE-TARGET-RE-REASON**, Severity: Medium), вакуумные ассерты в тестах строковых массивов и версии (**TEST-VACUUM-ASSERTIONS**, Severity: Low), отсутствие проверки граничных пробелов для скалярных строковых полей и компонентов (**WHITESPACE-BOUNDARY-EDGES**, Severity: Low), пропуск валидации опционального поля `settingsSchema` (**UNVALIDATED-SETTINGS-SCHEMA**, Severity: Low), а также расхождение кода ошибки `configurableEntities` с буквой ТЗ при сохранении обратной совместимости (**CONFIGURABLE-ENTITIES-REASON-MISMATCH**, Severity: Info).

### Сводная таблица находок:
| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **PROMOTE-TARGET-RE-REASON** | Контракт / Спецификация | При несовпадении `target` с `PROMOTE_TARGET_RE` возвращается `reason: 'invalid_type'` вместо `reason: 'invalid_promote_target'`; тестер замаскировал расхождение через `expect([...]).toContain` | `packages/contracts/src/validate-manifest.ts:117-120`, `packages/contracts/tests/validate-manifest.test.ts:405` | **Medium** | Подтверждено |
| **TEST-VACUUM-ASSERTIONS** | Тесты / Вакуумные проверки | Вакуумные утверждения `typeof info.reason === 'string' && length > 0` в тестах строковых массивов; размытый ассерт `['required', 'invalid_type']` для опционального поля `version` | `packages/contracts/tests/validate-manifest.test.ts:446, 490-492, 508-510, 526-528` | **Low** | Подтверждено |
| **WHITESPACE-BOUNDARY-EDGES** | Валидация / Краевые случаи | Поля `version`, `apiPrefix`, а также `slot` и `component` в `uiExtensions` не проверяются на ведущие и замыкающие пробелы (`trim() !== item`), в отличие от строковых массивов | `packages/contracts/src/validate-manifest.ts:153, 182, 188` | **Low** | Подтверждено |
| **UNVALIDATED-SETTINGS-SCHEMA** | Контракт / Архитектура | Поле `settingsSchema?: SettingsSchema \| string` интерфейса `BlockManifest` остается единственным невалидируемым полем манифеста (пропускает некорректные типы) | `packages/contracts/src/validate-manifest.ts:165-230`, `packages/contracts/src/BlockContract.ts:107` | **Low** | Подтверждено |
| **CONFIGURABLE-ENTITIES-REASON-MISMATCH** | Спецификация / Совместимость | Кодер вернул `unknown_configurable_entity` вместо указанного в ТЗ п. 7 `unknown_entity` для сохранения обратной совместимости с существующим тестом FND-CONTRACT-2 | `packages/contracts/src/validate-manifest.ts:221`, `agents/pair/done/FND-CTR-6-manifest-strict.md:57` | **Info** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Проверено:** `packages/contracts/src/validate-manifest.ts`, `packages/contracts/tests/validate-manifest.test.ts`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. Финансовые и денежные типы данных (`Money`, балансы, валюты, счета, транзакции) в изменённом коде отсутствуют.
  2. Запрещённые функции преобразования чисел с плавающей точкой (`parseFloat`, `toFixed`, `Math.round`, небезопасный `Number(raw)`) не используются.
  3. Все числовые операции ограничены итерациями по индексам массивов и вычислением длины строк (`.length > 0`).

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Проверено:** `packages/contracts/src/validate-manifest.ts`, `packages/contracts/tests/validate-manifest.test.ts`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. **Изоляция и SQL:**
     - Пакет `@krona/contracts` не выполняет прямых обращений к СУБД, не формирует SQL-запросов и не оперирует пулами соединений. Валидатор манифестов является чистой синхронной in-memory функцией.
  2. **Секреты в диффе:**
     - Токены, пароли, закрытые ключи и чувствительные данные в коде и тестах отсутствуют.
  3. **Защита от отражения ввода (No Reflected Input):**
     - В соответствии с требованием 8 ТЗ FND-CTR-6 ошибки валидации возвращают строго константные литералы:
       - `field`: `'manifest'`, `'id'`, `'name'`, `'version'`, `'apiPrefix'`, `'dependencies'`, `'permissions'`, `'entities'`, `'optionalDependencies'`, `'configurableEntities'`, `'eventsEmitted'`, `'eventsConsumed'`, `'routes'`, `'promoteTargets'`, `'uiExtensions'`.
       - `reason`: `'invalid_type'`, `'required'`, `'invalid_id'`, `'duplicate_promote_target'`, `'invalid_ui_extension'`, `'unknown_configurable_entity'`.
     - Значения сырых входных полей не конкатенируются и не интерполируются в текст ошибки или объект `details`.
     - Тест `packages/contracts/tests/validate-manifest.test.ts:632-654` явно проверяет передачу XSS-вектора `<script>alert("xss")</script>` в различные поля манифеста и подтверждает, что в объекте ошибки отсутствуют сырые фрагменты, а список ключей `details` строго ограничен `['field', 'reason']`.
  4. **Безопасность прототипов (Prototype Safety):**
     - Проверка свойств входных объектов выполняется через функцию `hasOwn(obj, key)`:
       ```ts
       function hasOwn(obj: object, key: string): boolean {
         return Object.prototype.hasOwnProperty.call(obj, key);
       }
       ```
     - Это гарантирует корректную работу с объектами, лишёнными прототипа (`Object.create(null)`), и блокирует чтение свойств, внедрённых через прототипное загрязнение (`__proto__`).
     - Тест на строках 282–292 подтверждает прототипную безопасность: свойства из цепочки прототипов корректно игнорируются.

---

## 4. Локали, часовые пояса и детерминизм

- **Проверено:** `packages/contracts/src/validate-manifest.ts`, `packages/contracts/tests/validate-manifest.test.ts`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. В коде отсутствуют вызовы `Intl.*`, `toLocaleDateString`, `localeCompare` и работа с объектом `Date`.
  2. Проверки форматов идентификаторов (`MODULE_ID_RE`) и целей перевода (`PROMOTE_TARGET_RE`) используют строгие регулярные выражения на ASCII-диапазонах (`[a-z0-9]`, `[A-Z]`), независимые от региональных настроек операционной системы или Node.js.
  3. Валидатор возвращает системные коды ошибок на английском языке, локализация которых осуществляется на верхних уровнях UI/CLI.

---

## 5. Тесты, регрессии и вакуумные проверки

- **Проверено:** `packages/contracts/tests/validate-manifest.test.ts`, коммиты `3fe3d53`, `5fc3b23`.
- **Статус:** **Замечания (обнаружены ослабленные и вакуумные ассерты).**
- **Детали проверки:**
  1. В сьюте отсутствуют отключенные тесты (`test.skip`, `describe.skip`, `it.todo`, `it.fails`).
  2. Все 57 тестов в `validate-manifest.test.ts` активны и выполняются успешно.
  3. Выявлены паттерны ослабления проверок тестером:
     - В блоке `describe('promoteTargets validation')` (строка 405) тестер использовал `expect(['invalid_promote_target', 'invalid_type']).toContain(reason)`, что позволило пройти тесту при возврате кодером `'invalid_type'`, противоречащем ТЗ п. 2.
     - В блоке `describe('rejection of empty and whitespace strings across all string arrays')` (строки 490-492, 508-510, 526-528) тестер вместо проверки конкретного значения `reason === 'invalid_type'` проверяет только `typeof info.reason === 'string' && (info.reason as string).length > 0`.
     - В блоке `describe('version validation')` (строка 446) тестер проверяет `expect(['required', 'invalid_type']).toContain(reason)`, допуская код `'required'` для опционального поля.

---

## 6. Детальный разбор находок

### PROMOTE-TARGET-RE-REASON: Расхождение кода ошибки в `promoteTargets` и скрывающий вакуумный тест
- **Категория:** Контракт ошибок / Несоответствие спецификации FND-CTR-6 п. 2
- **Файл:строка:**
  - `packages/contracts/src/validate-manifest.ts:117-120`
  - `packages/contracts/tests/validate-manifest.test.ts:405`
  - `agents/pair/done/FND-CTR-6-manifest-strict.md:34-35`
- **Суть:**
  В постановке задачи FND-CTR-6 требование 2 сформулировано однозначно:
  > *«2. `promoteTargets`, если задан: массив, каждый элемент проходит уже существующий `PROMOTE_TARGET_RE`. Иначе `{field:'promoteTargets', reason:'invalid_promote_target'}`.»*
  
  В реализации `packages/contracts/src/validate-manifest.ts` на строках 116–120:
  ```ts
  if (!PROMOTE_TARGET_RE.test(target)) {
    return err(
      new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }),
    );
  }
  ```
  Функция возвращает `reason: 'invalid_type'`.
  
  В тестах `packages/contracts/tests/validate-manifest.test.ts:405` тестер написал:
  ```ts
  expect(['invalid_promote_target', 'invalid_type']).toContain(reason);
  ```
  В результате тест остался зелёным, замаскировав невыполнение требования ТЗ.
- **Анализ причин:**
  В старом тестовом наборе FND-CONTRACT-2 на строке 226–231 присутствовал тест:
  ```ts
  assertValidationError(
    validateBlockManifest({
      ...validBase(),
      promoteTargets: [{ target: 'Deal', label: 'L', command: 'c' }],
    }),
    { field: 'promoteTargets', reason: 'invalid_type' },
  );
  ```
  Кодер столкнулся с конфликтом между новым требованием ТЗ (`invalid_promote_target`) и правилом 9 («Ничего из уже работающего не ломать»). Однако, в отличие от ситуации с `unknown_configurable_entity`, кодер:
  1. Не обновил старый тест (хотя правило 9 явно разрешало: *«Если какой-то из них опирался на то, что поле не проверяется, — это и есть найденный дефект, отметь в отчёте»*).
  2. Не упомянул сохранение `'invalid_type'` в секции отчёта «Что спорно».
  3. Тестер ослабил проверку в новом тесте через объединение `['invalid_promote_target', 'invalid_type']`.
- **Сценарий отказа:**
  1. Входные данные манифеста содержат цель перевода с невалидным форматом:
     ```json
     {
       "id": "ru.krona.helpdesk",
       "name": "Help Desk",
       "dependencies": ["ru.krona.core"],
       "permissions": ["helpdesk:read"],
       "entities": ["Ticket"],
       "promoteTargets": [{ "target": "crm_Deal", "label": "В сделку", "command": "crm.create" }]
     }
     ```
  2. `validateBlockManifest` возвращает `{ field: 'promoteTargets', reason: 'invalid_type' }`.
  3. Потребитель API (валидатор пакетов, CLI или панель управления) интерпретирует `invalid_type` как некорректный тип данных (ожидался массив/строка), а не как нарушение семантики идентификатора цели (`<block>.<Entity>`), что затрудняет диагностику и локализацию ошибки для разработчика модуля.
- **Уверенность:** Подтверждено.
- **Severity:** **Medium**.

---

### TEST-VACUUM-ASSERTIONS: Вакуумные утверждения в наборе тестов валидатора
- **Категория:** Тесты / Вакуумные проверки (Weak / Vacuum assertions)
- **Файл:строка:**
  - `packages/contracts/tests/validate-manifest.test.ts:446`
  - `packages/contracts/tests/validate-manifest.test.ts:490-492, 508-510, 526-528`
- **Суть:**
  В наборе тестов FND-CTR-6 выявлен ряд проверок, не валидирующих точные контракты возвращаемых ошибок:
  1. **Строковые массивы (строки 480–531):**
     В блоке параметризованных тестов для 8 массивов (`dependencies`, `permissions`, `entities`, `eventsEmitted`, `eventsConsumed`, `optionalDependencies`, `configurableEntities`, `routes`) проверки на пустую строку, пробельную строку и пробельный элемент рядом с валидными завершаются утверждением:
     ```ts
     const info = getFieldAndReason(res.error);
     expect(info.field).toBe(field);
     expect(typeof info.reason).toBe('string');
     expect((info.reason as string).length).toBeGreaterThan(0);
     ```
     Конкретное значение `reason: 'invalid_type'` не проверяется вообще. Любая произвольная строка в `reason` сделает тест зелёным.
  2. **Поле `version` (строка 446):**
     Тест на пустую и пробельную версию проверяет:
     ```ts
     expect(['required', 'invalid_type']).toContain(reason);
     ```
     Поле `version` является строго опциональным. Значение `reason: 'required'` семантически невозможно и ошибочно для опционального поля.
- **Сценарий отказа:**
  Если при рефакторинге валидатора кодер случайно вернёт для пустой строки в `routes` причину `'syntax_error'`, `'empty_value'` или `'unknown'`, все 24 теста строковых массивов останутся зелёными, скрыв регрессию контракта ошибок ядра.
- **Уверенность:** Подтверждено.
- **Severity:** **Low**.

---

### WHITESPACE-BOUNDARY-EDGES: Отсутствие проверки ведущих/замыкающих пробелов в скалярных полях и расширениях UI
- **Категория:** Валидация / Краевые случаи
- **Файл:строка:**
  - `packages/contracts/src/validate-manifest.ts:31-33, 152-154, 181-185, 187-191`
- **Суть:**
  Для всех строковых массивов в `validate-manifest.ts` реализовано строгое условие:
  ```ts
  if (!isNonEmptyString(item) || item.trim() !== item) {
    return err(new ValidationError({ field, reason: 'invalid_type' }));
  }
  ```
  Оно надёжно отклоняет ведущие и завершающие пробелы (`item.trim() !== item`).
  Однако вспомогательная функция `isNonEmptyString` проверяет только:
  ```ts
  function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
  }
  ```
  В результате скалярные поля и строковые свойства объектов проверяются только через `!isNonEmptyString`:
  - `version`: `if (!isNonEmptyString(obj.version))` — пропускает `" 1.0.0 "`, `"\t1.0.0\n"`.
  - `apiPrefix`: `if (!isNonEmptyString(obj.apiPrefix))` — пропускает `" /api/v1 "`, `"/api/v1\n"`.
  - `uiExtensions`: `if (!isNonEmptyString(slot) || !isNonEmptyString(component))` — пропускает `{ slot: " header.action ", component: " CreateButton " }`.
- **Сценарий отказа:**
  1. Сторонний модуль поставляет манифест с `apiPrefix: " /api/v1 "`. Валидатор возвращает `ok(manifest)`.
  2. При вызове `diffBlockManifests` префикс считывается как `" /api/v1 "`.
  3. HTTP-роутер сервера регистрирует пути вида `" /api/v1/items"`. Входящие клиентские HTTP-запросы `GET /api/v1/items` завершаются `404 Not Found`.
  4. Слот UI `" header.action "` не совпадает со слотом хоста `"header.action"`, из-за чего кнопка действия исчезает из интерфейса без каких-либо ошибок в логах.
- **Уверенность:** Подтверждено.
- **Severity:** **Low**.

---

### UNVALIDATED-SETTINGS-SCHEMA: Пропуск валидации опционального поля `settingsSchema`
- **Категория:** Контракт / Полнота валидации
- **Файл:строка:**
  - `packages/contracts/src/validate-manifest.ts:165-230`
  - `packages/contracts/src/BlockContract.ts:107`
- **Суть:**
  В интерфейсе `BlockManifest` объявлено поле:
  ```ts
  /** Схема настроек (инлайн) или путь к файлу схемы. */
  settingsSchema?: SettingsSchema | string;
  ```
  В функции `validateBlockManifest` после изменений FND-CTR-6 проверяются 14 из 15 полей контракта:
  `id`, `name`, `version`, `dependencies`, `optionalDependencies`, `permissions`, `entities`, `configurableEntities`, `eventsEmitted`, `eventsConsumed`, `promoteTargets`, `uiExtensions`, `apiPrefix`, `routes`.
  Поле `settingsSchema` — единственное поле, поиск по которому в `validate-manifest.ts` не даёт ни одного совпадения.
- **Сценарий отказа:**
  Модуль объявляет некорректную структуру настроек:
  ```json
  {
    "id": "ru.krona.analytics",
    "name": "Аналитика",
    "dependencies": [],
    "permissions": [],
    "entities": [],
    "settingsSchema": { "invalidField": 123 }
  }
  ```
  Или передаёт примитивный некорректный тип (`settingsSchema: 42`, `settingsSchema: false`).
  `validateBlockManifest` возвращает `ok(manifest as BlockManifest)`.
  При последующей попытке платформы прочитать `manifest.settingsSchema.groups` приложение аварийно падает с необработанным `TypeError: Cannot read properties of undefined (reading 'groups')` в рантайме.
- **Уверенность:** Подтверждено.
- **Severity:** **Low** *(в рамках границ FND-CTR-6 задача фокусировалась на перечисленных в ТЗ полях, но как архитектурный пробел контракта поле остаётся открытым)*.

---

### CONFIGURABLE-ENTITIES-REASON-MISMATCH: Несоответствие кода ошибки `unknown_configurable_entity` тексту ТЗ
- **Категория:** Спецификация / Обратная совместимость
- **Файл:строка:**
  - `packages/contracts/src/validate-manifest.ts:221`
  - `agents/pair/done/FND-CTR-6-manifest-strict.md:57`
  - `packages/contracts/tests/validate-manifest.test.ts:250, 553`
- **Суть:**
  В ТЗ FND-CTR-6 п. 7 указано:
  > *«7. configurableEntities должны быть подмножеством entities... Нарушение → `{field:'configurableEntities', reason:'unknown_entity'}`.»*
  
  В коде `validate-manifest.ts:221` возвращается:
  ```ts
  return validationErr('configurableEntities', 'unknown_configurable_entity');
  ```
  Кодер явно обосновал данное решение в отчёте: код `unknown_configurable_entity` был ранее зафиксирован в тесте FND-CONTRACT-2 (строка 250), и его изменение на `unknown_entity` привело бы к регрессии существующих тестов. Тестер поддержал оба варианта через `expect(['unknown_entity', 'unknown_configurable_entity']).toContain(reason)`.
  Решение кодера технически обосновано, однако создаёт формальное расхождение между формулировкой требования и реализацией.
- **Уверенность:** Подтверждено.
- **Severity:** **Info**.

---

## 7. Заключение и вердикт

PR #258 успешно решает поставленную задачу усиления валидации манифестов платформы (`validateBlockManifest`):
- Закрыты критические пробелы валидации опциональных массивов (`optionalDependencies`, `configurableEntities`, `routes`, `uiExtensions`), скаляров `version` и `apiPrefix`, а также инварианта `configurableEntities ⊆ entities`.
- Устранена уязвимость с приёмом пустых и пробельных идентификаторов во всех 8 строковых массивах.
- Полностью сохранены инварианты прототипной безопасности (`hasOwn`), отсутствия отражения входных данных в ошибках, детерминизма и независимости от локалей/часовых поясов.
- Полный сьют тестов монорепозитория (3779 тестов) и линтер зелёные.

**Рекомендации для следующих итераций:**
1. **Триаж `promoteTargets`:** Согласовать канонический код ошибки при нарушении `PROMOTE_TARGET_RE`: перейти на `reason: 'invalid_promote_target'` (обновив старый тест строки 230) либо официально закрепить `reason: 'invalid_type'` в спецификации.
2. **Устранение вакуумных ассертов:** В `validate-manifest.test.ts` заменить проверки `typeof reason === 'string'` и объединения `toContain` на строгие `expect(reason).toBe('invalid_type')`.
3. **Строгость пробелов для скаляров:** Применить проверку `val.trim() !== val` к `version`, `apiPrefix`, `slot` и `component`.
4. **Валидация `settingsSchema`:** В отдельной задаче добавить проверку структуры `settingsSchema` в `validateBlockManifest`.
