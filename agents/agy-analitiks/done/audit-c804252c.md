# Пост-мерж аудит: c804252c (FND-CFG-4: serializeSettingsValues / parseSettingsValues)

- **Аналитик:** `agy-analitiks`
- **Диапазон аудита:** `b3af6b354877e88263b8725bad9aa159140bf148`..`c804252cc2df09417ad0485638508fcb31af5275`
- **Merge PR:** #219 (`feat(config): serializeSettingsValues / parseSettingsValues (FND-CFG-4)`)
- **Исполнители:** Полоса `pair2` (кодер `agy2-codex`, тестер `agy2-test`)
- **Задача:** `FND-CFG-4` (`packages/config/src/settings-storage.ts`, безопасное детерминированное хранение настроек тенанта)
- **Дата:** 2026-09-13

---

## 1. Обзор изменений и контекст задачи

В рамках PR #219 реализован функционал сериализации и десериализации карты настроек тенанта в/из канонической JSON-строки для хранения в базе данных:
1. `packages/config/src/settings-storage.ts` — реализация функций `serializeSettingsValues(values: unknown): Result<string, ValidationError>` и `parseSettingsValues(raw: unknown): Result<Record<string, SettingsValue>, ValidationError>`.
2. `packages/config/src/index.ts` — реэкспорт функций и типа `SettingsValue` в серверной точке входа (без включения в браузерный `index.browser.ts`).
3. `packages/config/tests/settings-storage.test.ts` — набор из 39 тестов, проверяющий валидацию входных типов, бинарную сортировку ключей (`<`/`>`), детерминированность, защиту от прототипного загрязнения (`__proto__`, `constructor`, `prototype`), обработку минорных единиц валют и круговой цикл (`parse(serialize(x)) === x`).
4. `agents/pair2/done/FND-CFG-4-settings-storage.md` — отчёт исполнителей о выполнении задания.

---

## 2. Анализ по обязательным направлениям

### 2.1. Деньги и количества
**Статус: Проверено, чисто.**
- В контракте `SettingsValue = string | boolean | readonly string[]` числовой тип `number` и `bigint` полностью исключены из допустимых значений.
- В коде [`packages/config/src/settings-storage.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-storage.ts) отсутствуют вызовы `Number`, `parseFloat`, `parseInt`, `toFixed`. Любые числовые примитивы осознанно отвергаются функцией `isValidSettingsValue` с возвратом `err(new ValidationError({ field: key, reason: 'invalid_value' }))`.
- Минорные денежные единицы (центы, копейки) и целочисленные счётчики передаются и сохраняются строго в виде строк (например, `"100500"`), что подтверждено специализированным тестом `Requirement 11 — Numbers and minor units handled strictly as strings`. Искажения точности чисел с плавающей точкой исключены.

### 2.2. Изоляция арендаторов, RLS, SQL-инъекции, секреты и отражение ввода
**Статус: Проверено, чисто (за исключением замечаний CFG-STOR-1 и CFG-STOR-2).**
- **Изоляция / RLS / SQL:** Модуль является чистой утилитой преобразования данных в памяти (pure data transformation utility) и не выполняет прямых SQL-запросов к СУБД.
- **Отражение непроверенного ввода (Value Leakage):** Проверено строго. Во всех путях возврата ошибок `ValidationError` передаются исключительно имена свойств (`field`) и код причины (`reason`). Значения полей (в которых могут храниться приватные ключи, токены интеграций или пароли) никогда не интерполируются в текст ошибки и не возвращаются наружу (проверено тестами `Requirement 12`).
- **Секреты в диффе:** В диффе отсутствуют хардкод-токены, приватные ключи или учетные данные.

### 2.3. Локализация и независимость от окружения хоста
**Статус: Проверено, чисто.**
- Каноническая сортировка ключей в `serializeSettingsValues` реализована через бинарные операторы сравнения символов:
  ```ts
  function compareKeys(a: string, b: string): number {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  ```
  Использование `localeCompare`, подверженного влиянию системной локали хоста, отсутствует.
- Зависимостей от системного часового пояса нет.

### 2.4. Регрессии и вакуумные тесты
**Статус: Проверено, чисто.**
- Набор тестов (`settings-storage.test.ts`) содержит 39 тестов, покрывающих все требования спецификации FND-CFG-4.
- Маркеры пропуска (`.skip`, `.only`, `it.fails`, `it.todo`) отсутствуют.
- Все вспомогательные функции проверки (`expectOk`, `expectError`) строго проверяют тип результата и выбрасывают исключения в случае несовпадения контракта.
- Полный тестовый прогон пакета `@krona/config` (22 тестовых файла, 780 тестов) проходит успешно без единого падения.
- Статический анализ (`eslint .`) и проверка типов (`tsc --build`) завершаются без ошибок.

---

## 3. Детальные находки

### CFG-STOR-1. Двойное чтение свойств (TOCTOU) в `serializeSettingsValues` при работе с динамическими геттерами

- **Файл:** [`packages/config/src/settings-storage.ts:77, 85`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-storage.ts#L77-L85)
- **Severity:** Medium
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   В функции `serializeSettingsValues` обход ключей входного объекта выполняется дважды:
   - В первом цикле (строки 73–81) выполняется валидация: `const val = values[key]; if (!isValidSettingsValue(val)) ...`
   - Во втором цикле (строки 84–87) выполняется сериализация: `const val = values[key]; pairs.push(`${JSON.stringify(key)}:${JSON.stringify(val)}`);`
   Если входной объект `values` содержит геттер или обёрнут в `Proxy`, повторное обращение `values[key]` во втором цикле обращается к геттеру заново. Это классическая уязвимость Time-of-Check to Time-of-Use (TOCTOU).

2. **Сценарий отказа (доказательство):**
   Передаём объект с геттером, меняющим возвращаемое значение между вызовами:
   ```ts
   let count = 0;
   const malicious = {
     get evil() {
       return count++ === 0 ? "valid_value" : { nested: "unvalidated_payload" };
     }
   };
   const result = serializeSettingsValues(malicious);
   ```
   **Фактический результат:**
   `result.ok` равен `true`, сериализованная строка:
   `{"evil":{"nested":"unvalidated_payload"}}`.
   
   В базу данных сохраняется структура с вложенным объектом, что прямо нарушает Требование 2 спецификации («Значение не string | boolean | string[] -> err»).

3. **Рекомендация:**
   Сохранять провалидированные значения уже на первом проходе в локальный массив пар `[key, val]`, либо сериализовать пары сразу в первом цикле после валидации:
   ```ts
   const pairs: string[] = [];
   for (const key of sortedKeys) {
     if (isUnsafeKey(key)) {
       return err(new ValidationError({ field: key, reason: 'unsafe_key' }));
     }
     const val = values[key];
     if (!isValidSettingsValue(val)) {
       return err(new ValidationError({ field: key, reason: 'invalid_value' }));
     }
     pairs.push(`${JSON.stringify(key)}:${JSON.stringify(val)}`);
   }
   return ok(`{${pairs.join(',')}}`);
   ```

---

### CFG-STOR-2. Затенение методов `Object.prototype` в результирующем объекте `parseSettingsValues`

- **Файл:** [`packages/config/src/settings-storage.ts:148, 151-156`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/src/settings-storage.ts#L148-L156)
- **Severity:** Low
- **Уверенность:** Подтверждено (воспроизведено сценарием)

1. **Суть:**
   Результирующий объект создаётся как пустой объектный литерал `{}`:
   ```ts
   const result: Record<string, SettingsValue> = {};
   ```
   После чего для каждого свойства вызывается `Object.defineProperty(result, key, { ... })`.
   Если в настройках тенанта присутствует валидный ключ, имя которого совпадает со стандартными методами объекта (например, `"toString"`, `"valueOf"`, `"toLocaleString"`, `"hasOwnProperty"`), значение ключа затеняет встроенный метод прототипа `Object.prototype`.

2. **Сценарий отказа:**
   При парсинге строки `raw = '{"toString": "custom_name"}'`:
   ```ts
   const res = parseSettingsValues('{"toString": "custom_name"}');
   const settings = res.value;
   // Последующий стандартный вызов в коде приложения:
   console.log(`Config: ${settings}`); // TypeError: settings.toString is not a function
   ```
   Аналогично, если в коде вызывается `settings.hasOwnProperty('key')`, происходит фатальный сбой `TypeError: settings.hasOwnProperty is not a function`.

3. **Рекомендация:**
   Использовать `Object.create(null)` для создания результирующего словаря (что было прямо предложено в Требовании 8 спецификации FND-CFG-4: «Object.create(null) либо Object.defineProperty»):
   ```ts
   const result: Record<string, SettingsValue> = Object.create(null);
   ```
   Это полностью изолирует объект от прототипа и исключает коллизии со встроенными методами.

---

### CFG-STOR-3. Инженерное примечание: Семантика обхода свойств целочисленных ключей в V8

- **Файл:** [`packages/config/tests/settings-storage.test.ts:187-203`](file:///srv/projects/wt-analyst-agy-analitiks/packages/config/tests/settings-storage.test.ts#L187-L203), коммит `3ce45c2`
- **Severity:** Info
- **Уверенность:** Подтверждено

1. **Суть:**
   В коммите `3ce45c2` тестер `agy2-test` скорректировал проверку канонического порядка ключей в тесте `Requirement 3`.
   Изначально тест парсил сериализованную JSON-строку обратно через `JSON.parse` и проверял порядок `Object.keys(JSON.parse(serialized))`. По спецификации ECMA-262 (`OrdinaryOwnPropertyKeys`) целочисленные ключи-индексы (например, `"1"`) всегда перечисляются первыми в свойствах объекта JavaScript, независимо от порядка ключей в JSON-строке.
   Тестер исправил проверку на текстуальный разбор регулярным выражением:
   ```ts
   const parsedKeys = [...serialized.matchAll(/"([^"\\]+)":/g)].map((m) => m[1]);
   ```
2. **Значение для потребителей:**
   Сериализатор `serializeSettingsValues` формирует строго канонический байтовый порядок ASCII (`'-'` (45) < `'1'` (49) < `'A'` (65) < ...).
   Однако сервисам ядра, рассчитывающим детерминированные криптографические хеши версий настроек, необходимо вычислять хеш **напрямую от выходной строки `serializeSettingsValues`**, а не от объекта, полученного после `parseSettingsValues`, так как движок V8 переупорядочивает целочисленные ключи при создании объекта в памяти.

---

## 4. Сводная таблица находок

| ID | Название | Файл:Строка | Уверенность | Severity |
| :--- | :--- | :--- | :--- | :--- |
| **CFG-STOR-1** | Двойное чтение свойств (TOCTOU) через геттеры в `serializeSettingsValues` | `packages/config/src/settings-storage.ts:77, 85` | Подтверждено | Medium |
| **CFG-STOR-2** | Затенение методов `Object.prototype` в результате `parseSettingsValues` | `packages/config/src/settings-storage.ts:148, 151` | Подтверждено | Low |
| **CFG-STOR-3** | Семантика обхода свойств целочисленных ключей V8 при хешировании | `packages/config/tests/settings-storage.test.ts:187-203` | Подтверждено | Info |

---

## 5. Заключение

Пулл-реквест #219 (коммит `c804252c`, задача FND-CFG-4) в целом выполнен на высоком инженерном уровне и решает поставленную задачу безопасного и детерминированного хранения настроек тенанта:
- Инварианты работы с валютами соблюдены: числа отсутствуют, минорные единицы сохраняются как строки;
- Безопасность данных соблюдена: утечки секретных значений в текстах ошибок исключены;
- Защита от Prototype Pollution (`__proto__`, `constructor`, `prototype`) работает как на уровне JSON-парсера, так и при создании свойств;
- Выявленная находка **CFG-STOR-1 (Medium)** показывает потенциальный путь обхода валидации при передаче объектов с динамическими геттерами и рекомендуется к устранению оптимизацией в один проход (объединение валидации и сериализации в один цикл);
- Находка **CFG-STOR-2 (Low)** носит характер защиты от граничных случаев при использовании названий встроенных методов в качестве настроек тенанта.
