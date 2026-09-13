# Пост-мерж аудит: c542111e (FND-CFG-5: extractSettingsDefaults / applySettingsDefaults)

- **Аналитик:** `agy-analitiks`
- **Диапазон аудита:** `c3224acf3666314ba21dd90af20373f5a7cba2b4`..`c542111e46203a4e073836d38798c724c7429b4e`
- **Merge PR:** #224 (`feat(config): extractSettingsDefaults / applySettingsDefaults (FND-CFG-5)`)
- **Исполнители:** Полоса `pair2` (кодер `agy2-codex`, тестер `agy2-test`)
- **Задача:** `FND-CFG-5` (`packages/config/src/settings-defaults.ts`, стартовые настройки нового тенанта по дескриптору)
- **Дата:** 2026-09-13

---

## 1. Обзор изменений и контекст задачи

В рамках PR #224 реализован механизм формирования дефолтных настроек и их наложения на предоставленные тенантом значения:
1. `packages/config/src/settings-defaults.ts` — реализация функций `extractSettingsDefaults(schema: unknown): Result<Record<string, SettingsValue>, ValidationError>` и `applySettingsDefaults(schema: unknown, provided: unknown): Result<Record<string, SettingsValue>, ValidationError>`.
2. `packages/config/src/settings-values.ts` — корректировка валидации полей типов `date` и `datetime`: разрешение передачи пустой строки `''` для необязательных полей (`!field.required`).
3. `packages/config/src/index.ts` — экспорт функций модуля `settings-defaults.js` в серверную точку входа пакета `@krona/config` (браузерный `index.browser.ts` не затронут).
4. `packages/config/tests/settings-defaults.test.ts` — набор из 31 теста, покрывающий валидацию входных параметров, таблицу значений по умолчанию, честное опущение обязательных текстовых полей и дат, детерминированный порядок ключей, иммутабельность/заморозку результатов и сквозную интеграцию с `validateSettingsValues`.
5. `agents/pair2/done/FND-CFG-5-settings-defaults.md` — отчёт исполнителей о выполнении задачи.

---

## 2. Анализ по обязательным направлениям

### 2.1. Деньги и количества
**Статус: Проверено, чисто.**
- Поля типов `integer` и `money` согласно таблице требований спецификации строго инициализируются строковыми минорными единицами `'0'`.
- В коде [`packages/config/src/settings-defaults.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-defaults.ts) полностью отсутствуют вызовы `Number`, `parseFloat`, `parseInt`, `toFixed`, `BigInt`, `Math`. Единственное вхождение ключевого слова `number` — тип возврата функции посимвольного сравнения строк `compareKeys(a: string, b: string): number`.
- Числовой тип `number` принципиально исключен из контракта `SettingsValue = string | boolean | readonly string[]`.
- Преобразования с потерей точности float исключены.

### 2.2. Изоляция арендаторов, RLS, SQL-инъекции, секреты и отражение ввода
**Статус: Проверено, чисто.**
- **Изоляция / RLS / SQL:** Модуль представляет собой чистую функцию трансформации данных в памяти и не выполняет запросов к базе данных.
- **Отражение ввода (Value Leakage):** Во всех точках возврата ошибок `ValidationError` передаются исключительно имя свойства (`field`) и константный код причины (`reason`). Значения полей (в которых могут находиться токены интеграций, пароли или секретные ключи) никогда не интерполируются в сообщение об ошибке. Это подтверждено тестом `Requirement 7: does not reflect raw values or secrets in ValidationError details or message`.
- **Защита прототипа (Prototype Pollution):** Ключи `__proto__`, `constructor`, `prototype` отсекаются функцией `isUnsafeKey`. Передача `__proto__` в качестве собственного свойства `provided` немедленно отклоняется с кодом `unknown_key`.
- **Секреты в диффе:** В коде и тестах отсутствуют хардкод-секреты, приватные ключи или токены.

### 2.3. Локализация и независимость от окружения хоста
**Статус: Проверено, чисто.**
- Детерминированная сортировка ключей реализована через строгое посимвольное ASCII-сравнение:
  ```ts
  function compareKeys(a: string, b: string): number {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  ```
  Использование зависящего от системной локали хоста метода `localeCompare` исключено.
- В коде отсутствуют зависимости от локали и системного часового пояса (`Intl`, `Date`, `new Date()`).
- В рамках данного PR пользовательские UI-строки интерфейса не добавлялись.

### 2.4. Регрессии и вакуумные тесты
**Статус: Проверено, чисто.**
- Тестовый набор `settings-defaults.test.ts` содержит 31 тест, полностью покрывающий заявленные требования спецификации FND-CFG-5.
- Маркеры пропуска тестов (`.skip`, `.only`, `it.fails`, `it.todo`) отсутствуют.
- Вспомогательные функции проверки `expectOk` и `expectError` строго проверяют тип результата и выбрасывают исключения при несовпадении типа `Result`.
- Полный тестовый прогон проекта (116 тестовых файлов, 2944 теста), линтер (`eslint .`) и сборка типов (`tsc --build`) проходят штатно.

---

## 3. Детальные находки

### CFG-DEF-1. Значение `provided[key] === undefined` подавляет подстановку дефолта и нарушает контракт типа `SettingsValue`

- **Файл:** [`packages/config/src/settings-defaults.ts:187-195`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-defaults.ts#L187-L195)
- **Severity:** Medium
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   В функции `applySettingsDefaults` объединение переданных значений и дефолтов выполнено следующим образом:
   ```ts
   const combined: Record<string, SettingsValue> = {};
   for (const key of fieldMap.keys()) {
     if (hasOwn(provided, key)) {
       const val = (provided as Record<string, unknown>)[key];
       combined[key] = Array.isArray(val) ? Object.freeze([...val]) : (val as SettingsValue);
     } else if (hasOwn(defaults, key)) {
       const defVal = defaults[key];
       if (defVal !== undefined) {
         combined[key] = defVal;
       }
     }
   }
   ```
   Проверка `hasOwn(provided, key)` истинна даже в том случае, когда свойство присутствует в объекте со значением `undefined` (например, при передаче объекта `{ title: undefined }`, что является стандартным результатом деструктуризации параметров или разбора HTTP-запросов).
   
   В этом случае:
   1. Ветка `else if (hasOwn(defaults, key))` не срабатывает, и значение по умолчанию **не подставляется**.
   2. Значение `val = undefined` записывается в `combined[key]`.
   3. Функция возвращает объект, содержащий свойство со значением `undefined`. Это прямо нарушает заявленный тип возврата `Result<Record<string, SettingsValue>, ValidationError>`, так как тип `SettingsValue = string | boolean | readonly string[]` не включает `undefined`.

2. **Сценарий отказа (доказательство):**
   ```ts
   const schema = {
     groups: [
       {
         key: 'g',
         label: 'General',
         fields: [
           { key: 'title', type: 'text', label: 'Title', required: false },
           { key: 'retries', type: 'integer', label: 'Retries', required: false },
         ],
       },
     ],
   };

   // Имитация деструктуризации входного запроса тенанта:
   const userInput = { title: undefined };
   const res = applySettingsDefaults(schema, userInput);

   // Фактический результат:
   // res.ok === true
   // res.value.title === undefined  (вместо дефолтного '')
   // res.value.retries === '0'
   ```
   При последующей валидации через `validateSettingsValues` поле `title` (как необязательное со значением `undefined`) будет пропущено валидатором и не попадет в итоговый набор настроек, лишая тенант стартового значения.

3. **Рекомендация:**
   Считать значение «предоставленным» только тогда, когда оно присутствует и не равно `undefined`:
   ```ts
   if (hasOwn(provided, key) && (provided as Record<string, unknown>)[key] !== undefined) {
     const val = (provided as Record<string, unknown>)[key];
     combined[key] = Array.isArray(val) ? Object.freeze([...val]) : (val as SettingsValue);
   } else if (hasOwn(defaults, key)) {
     const defVal = defaults[key];
     if (defVal !== undefined) {
       combined[key] = defVal;
     }
   }
   ```

---

### CFG-DEF-2. Затенение методов `Object.prototype` в результирующем объекте `createSortedFrozenRecord`

- **Файл:** [`packages/config/src/settings-defaults.ts:34-43`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-defaults.ts#L34-L43)
- **Severity:** Low
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   Результирующий словарь создаётся на базе стандартного объектного литерала `{}`:
   ```ts
   function createSortedFrozenRecord(
     entries: Record<string, SettingsValue>,
   ): Record<string, SettingsValue> {
     const sortedKeys = Object.keys(entries).sort(compareKeys);
     const result: Record<string, SettingsValue> = {};
     for (const key of sortedKeys) {
       const val = entries[key];
       Object.defineProperty(result, key, {
         value: Array.isArray(val) ? Object.freeze([...val]) : val,
         enumerable: true,
         writable: false,
         configurable: false,
       });
     }
     return Object.freeze(result);
   }
   ```
   Если дескриптор схемы содержит поле с ключом, совпадающим с именем метода `Object.prototype` (например, `"toString"`, `"valueOf"`, `"hasOwnProperty"`), значение поля перезаписывает метод на экземпляре объекта.
   
   В результате стандартные операции JavaScript (строковая интерполяция в логах, вызов `hasOwnProperty`) аварийно завершаются фатальной ошибкой `TypeError`.

2. **Сценарий отказа (доказательство):**
   ```ts
   const schema = {
     groups: [
       {
         key: 'g',
         label: 'G',
         fields: [
           { key: 'toString', type: 'text', label: 'Description', required: false },
         ],
       },
     ],
   };

   const res = extractSettingsDefaults(schema);
   const defaults = res.value;

   // Попытка стандартного логирования объекта:
   console.log(`Defaults: ${defaults}`);
   // Uncaught TypeError: Cannot convert object to primitive value
   ```

3. **Рекомендация:**
   Использовать `Object.create(null)` для создания чистого словаря без прототипа (как прямо рекомендовано в Требовании 6 спецификации FND-CFG-5):
   ```ts
   const result: Record<string, SettingsValue> = Object.create(null);
   ```

---

### CFG-DEF-3. Несогласованность обработки пустого ключа (`field.key === ''`) между `extractSettingsDefaults` и `applySettingsDefaults`

- **Файл:** [`packages/config/src/settings-defaults.ts:63, 156`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-defaults.ts#L63)
- **Severity:** Low
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   В функции `extractSettingsDefaults` при переборе полей схемы выполняется строгая проверка непустой строки ключа:
   ```ts
   if (!isPlainObject(field) || typeof field.key !== 'string' || field.key.length === 0) {
     continue;
   }
   ```
   В то же время в `applySettingsDefaults` при сборе карты допустимых полей `fieldMap` проверка `field.key.length === 0` отсутствует:
   ```ts
   if (
     isPlainObject(field) &&
     typeof field.key === 'string' &&
     !isUnsafeKey(field.key) &&
     !fieldMap.has(field.key)
   ) {
     fieldMap.set(field.key, field);
   }
   ```
   Если на вход передана ненормализованная схема (или сторонний объект), содержащий поле с пустым ключом `{ key: '', type: 'text' }`:
   - `extractSettingsDefaults` корректно проигнорирует это поле;
   - `applySettingsDefaults` добавит ключ `""` в `fieldMap`, что позволит вызывающему передать `{ "": "malformed" }` без ошибки `unknown_key`, и этот ключ попадет в результирующий объект.

2. **Сценарий отказа (доказательство):**
   ```ts
   const rawSchema = {
     groups: [
       {
         key: 'g',
         label: 'G',
         fields: [{ key: '', type: 'text', label: 'Empty Key', required: false }],
       },
     ],
   };

   const ext = extractSettingsDefaults(rawSchema);
   // ext.value -> {} (пустой ключ отброшен)

   const app = applySettingsDefaults(rawSchema, { '': 'unwanted' });
   // app.value -> { '': 'unwanted' } (пустой ключ принят без ошибки unknown_key)
   ```

3. **Рекомендация:**
   Добавить проверку длины ключа в строку 156 функции `applySettingsDefaults`:
   ```ts
   if (
     isPlainObject(field) &&
     typeof field.key === 'string' &&
     field.key.length > 0 &&
     !isUnsafeKey(field.key) &&
     !fieldMap.has(field.key)
   )
   ```

---

### CFG-DEF-4. Многократный доступ к свойствам схемы (`schema.groups`) в `applySettingsDefaults` (TOCTOU)

- **Файл:** [`packages/config/src/settings-defaults.ts:142, 151, 179`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-defaults.ts#L142-L179)
- **Severity:** Low
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   В функции `applySettingsDefaults` обращение к свойству `schema.groups` выполняется четырежды:
   1. Строка 142: `!Array.isArray(schema.groups)` (первое чтение);
   2. Строка 151: `for (const group of schema.groups)` (второе чтение);
   3. Строка 179: вызов `extractSettingsDefaults(schema)`, где свойства считываются в третий и четвертый раз (строки 51 и 58).
   
   Помимо избыточных циклов обхода одного и того же дерева объектов, это создаёт уязвимость класса TOCTOU при передаче объекта схемы с динамическими геттерами или `Proxy`: состояние структуры между проверкой допустимых ключей и извлечением значений по умолчанию может рассинхронизироваться, вызывая ложные ошибки `unknown_key`.

2. **Рекомендация:**
   Кешировать массив `groups` в локальную переменную и передавать его либо объединить обход схемы для извлечения дефолтов и формирования `fieldMap` в один проход.

---

### CFG-DEF-5. Архитектурное примечание: Модификация `packages/config/src/settings-values.ts` вне границ задания FND-CFG-5

- **Файл:** [`packages/config/src/settings-values.ts:149-157, 168-176`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-values.ts#L149-L176)
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В спецификации задания `FND-CFG-5` были явно обозначены границы:
   > *Серверный. `settings-schema.ts`, `settings-values.ts`, `settings-diff.ts`, `settings-storage.ts` — НЕ менять.*
   > *Границы: Только `packages/config/src/settings-defaults.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/settings-defaults`.*

   В коммите `585852d` исполнители внесли изменения в `packages/config/src/settings-values.ts`, разрешив передачу пустой строки `''` для полей типов `date` и `datetime`, если они не являются обязательными (`!field.required`).
   
   Причиной послужило внутреннее противоречие в формулировке требований спецификации:
   - Спецификация определяла, что для необязательных дат значением по умолчанию является пустая строка `''`;
   - Обязательный сквозной тест требовал, чтобы результат `applySettingsDefaults(schema, {})` принимался `validateSettingsValues` без ошибок;
   - Прежняя реализация `validateSettingsValues` строго требовала соответствия `DATE_REGEX` для любых переданных строковых значений `date`/`datetime` и отвергала пустую строку `''` с ошибкой `invalid_value`.

2. **Следствие для системы:**
   Изменение `settings-values.ts` является логичным и гармонизирует валидацию дат с поведением текстовых полей (`text`). Однако вызывающим компонентам платформы следует учитывать, что пустая строка `''` теперь является валидным значением настроек тенанта для полей даты и времени в хранилище `settings-storage`, а не только в дефолтах.

---

## 4. Сводная таблица находок

| ID | Название | Файл:Строка | Уверенность | Severity |
| :--- | :--- | :--- | :--- | :--- |
| **CFG-DEF-1** | `provided[key] === undefined` подавляет подстановку дефолта и нарушает тип `SettingsValue` | `packages/config/src/settings-defaults.ts:187` | Подтверждено | Medium |
| **CFG-DEF-2** | Затенение методов `Object.prototype` в результате `createSortedFrozenRecord` | `packages/config/src/settings-defaults.ts:34` | Подтверждено | Low |
| **CFG-DEF-3** | Несогласованность фильтрации пустого ключа (`field.key === ''`) | `packages/config/src/settings-defaults.ts:63, 156` | Подтверждено | Low |
| **CFG-DEF-4** | Многократный доступ к свойствам схемы (`schema.groups`) в `applySettingsDefaults` | `packages/config/src/settings-defaults.ts:142, 151, 179` | Подтверждено | Low |
| **CFG-DEF-5** | Модификация `settings-values.ts` вне формальных границ задачи (коллизия спецификации) | `packages/config/src/settings-values.ts:149, 168` | Подтверждено | Info |

---

## 5. Заключение

Пулл-реквест #224 (коммит `c542111e`, задача FND-CFG-5) успешно реализует ключевой фундамент инициализации настроек нового тенанта:
- Инварианты работы с денежными суммами и количествами соблюдены: числа отсутствуют, минорные единицы представлены строками `'0'`;
- Утечки чувствительных данных в ошибках исключены: возвращаются строго константные коды `{ field, reason }`;
- Алгоритм сортировки ключей детерминирован и не зависит от локали хоста;
- Тестовое покрытие охватывает 31 сценарий, регрессий в существующем наборе тестов проекта (2944 теста) нет;
- Находка **CFG-DEF-1 (Medium)** требует внимания: проверка `hasOwn(provided, key)` без учета `undefined` приводит к утечке `undefined` в типизированный результат настроек при передаче частично заполненных объектов;
- Находки **CFG-DEF-2**, **CFG-DEF-3**, **CFG-DEF-4 (Low)** носят характер граничных случаев и оптимизации чистоты словарей (`Object.create(null)`).
