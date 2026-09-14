# Пост-мерж аудит: 45ab835d (agy-analitiks)

- **Диапазон аудита:** `69e508105e6f5762252ceba9594d04345011a883..45ab835d7343317c72d7654e26912b71e7b455b1`
- **Короткий SHA:** `45ab835d`
- **Влитые Pull Requests в диапазоне:**
  - **PR #276:** `feat(core): buildEntitySchema (FND-CORE-1)` от ветки `pair/entity-schema` в `main`
  - **PR #277:** `feat(db): buildCountQuery (FND-DB-6)` от ветки `pair2/count-query` в `main`
  - **PR #278:** `chore(agents): замечание приёмки FND-API-14` (#278) от ветки `review/api14-finding` в `main`
- **Коммиты в диапазоне:**
  - `45ab835` Merge pull request 'chore(agents): замечание приёмки FND-API-14' (#278) from review/api14-finding into main
  - `7b6e58f` chore(agents): задача FND-CTR-10 по находке аудита + архив отчёта grok
  - `06b3ee9` chore(agents): замечание приёмки FND-API-14 + архив отчёта 69e50810
  - `df2d192` Merge pull request 'feat(db): buildCountQuery (FND-DB-6)' (#277) from pair2/count-query into main
  - `1ad75f1` Merge pull request 'feat(core): buildEntitySchema (FND-CORE-1)' (#276) from pair/entity-schema into main
  - `48b0298` chore(pair): move FND-CORE-1 to done (all tests green)
  - `5d16fa2` docs(pair): move FND-CORE-1 to review with coder report
  - `95ef8e2` test(core): add comprehensive tests for buildEntitySchema (FND-CORE-1)
  - `484251c` feat(core): implement buildEntitySchema
  - `46f025a` feat(core): declare buildEntitySchema surface
  - `1fbfc02` chore(pair2): перенести задачу FND-DB-6 в done (гейт пройден)
  - `fc98794` chore(pair2): перенести задачу FND-DB-6 в review (отчёт кодера)
  - `b6dd5ef` feat(db): implement buildCountQuery SQL builder (FND-DB-6)
  - `a145ae3` test(db): добавить тесты buildCountQuery по спецификации FND-DB-6
  - `f6129b7` feat(db): surface buildCountQuery signatures (FND-DB-6)
- **Затронутые файлы в диффе:**
  - `packages/core/src/entity-schema.ts` *(новая реализация FND-CORE-1)*
  - `packages/core/src/index.ts` *(экспорт buildEntitySchema, EntitySchema, EntitySchemaField)*
  - `packages/core/tests/entity-schema.test.ts` *(комплексный сьют тестов FND-CORE-1)*
  - `packages/db/src/count-query.ts` *(новая реализация FND-DB-6)*
  - `packages/db/src/index.ts` *(экспорт buildCountQuery, CountQuerySpec)*
  - `packages/db/tests/count-query.test.ts` *(комплексный сьют тестов FND-DB-6)*
  - `agents/pair/coder-inbox/FND-CORE-1-entity-schema.md` → `agents/pair/done/FND-CORE-1-entity-schema.md` *(перемещение задачи и отчёт)*
  - `agents/pair2/coder-inbox/FND-DB-6-count-query.md` → `agents/pair2/done/FND-DB-6-count-query.md` *(перемещение задачи и отчёт)*
  - `agents/pair/coder-inbox/FND-CTR-10-nested-unsafe-keys.md` *(задача по результатам предыдущего аудита 69e50810)*
  - `agents/pair3/coder-inbox/ЗАМЕЧАНИЕ-ПРИЁМКИ-FND-API-14.md` *(замечания ревьюера по FND-API-14)*
  - `agents/agy-analitiks/done/audit-69e50810.md` *(архивация отчёта agy-analitiks)*
  - `agents/grok/done/audit-69e50810.md` *(архивация отчёта grok)*
  - `VALIDATION-REPORT.md` *(обновление счетчика markdown-документов)*
- **Аналитик:** `agy-analitiks` (независимая панель аналитиков платформы Krona)
- **Дата аудита:** 2026-09-14

---

## 1. Резюме

В диапазоне `69e50810..45ab835d` в ветку `main` влиты два функциональных PR фундамента платформы и один сервисный PR:
1. **PR #276 (FND-CORE-1):** Реализация функции `buildEntitySchema` первой парой (`pair`). Функция объединяет системные поля ядра и кастомные поля модулей в единую детерминированную схему сущности (`EntitySchema`), предотвращает затенение системных полей кастомными (`shadows_system_field`), валидирует поля через `validateFieldDefinition`, обеспечивает стабильный порядок (системные в исходном порядке, кастомные по возрастанию ключа через `<`/`>`) и возвращает глубоко замороженный результат (`deepFreeze`).
2. **PR #277 (FND-DB-6):** Реализация конструктора SQL-запросов подсчёта строк `buildCountQuery` второй парой (`pair2`). Функция генерирует безопасный параметризованный SQL `SELECT COUNT(*) FROM <table> [WHERE ...]` под теми же ограничениями (`allowedColumns`, `whereEquals`), что и `buildSelectQuery`, исключая утечку данных и расхождение между пагинатором и выборкой.
3. **PR #278:** Служебный коммит ревьюера, фиксирующий замечания приёмки по `FND-API-14`, постановку задачи `FND-CTR-10` по устранению найденной аудитом уязвимости вложенных опасных ключей в `payload`, а также отчёты аудита SHA `69e50810`.

### Сводка по контрольным направлениям:

- **Деньги и количества (Money & Precision):** **Чисто.**
  Операции с плавающей точкой (`number`, `parseFloat`, `toFixed`, `Math.*`) на денежных путях отсутствуют. В `buildEntitySchema` сохраняется полная поддержка полей типа `'money'`, которые при валидации через `validateFieldDefinition` и `coerceFieldValue` работают строго в целых минорных единицах как `bigint`. Функция `buildCountQuery` не производит численных вычислений и возвращает SQL-строку запроса; для нумерации плейсхолдеров условий используется `BigInt` (защита от целочисленного переполнения).
- **Изоляция арендаторов, RLS, SQL-инъекции, секреты, отражение ввода:** **Чисто.**
  Прямое внедрение SQL невозможно: имена таблиц валидируются и экранируются через `quoteQualifiedIdentifier` (двойные кавычки, запрет управляющих символов `< 0x20`, длина частей до 63 байт), имена колонок фильтруются по белому списку `allowedColumns` и экранируются через `quoteIdentifier`. Все значения условий параметризуются через `$1, $2...`. Запросы `buildCountQuery` наследуют единые ограничения изоляции арендаторов (`whereEquals: ['tenant_id', ...]`). Ошибки валидации в обоих модулях возвращают исключительно литералы `{ field, reason }` без интерполяции значений или идентификаторов. Секреты в коде и тестах отсутствуют. Прототипная безопасность обеспечена локальными хелперами `hasOwn` (`Object.prototype.hasOwnProperty.call`).
- **Локали, часовые пояса и детерминизм:** **Чисто.**
  Сортировка кастомных полей в `buildEntitySchema` выполняется строго по кодовым точкам через операторы `<`/`>` без использования `localeCompare`, что исключает зависимость от локали хост-системы. Функции не обращаются к `Intl.*`, системным часовым поясам или объекту `Date`. Повторные вызовы с идентичными аргументами абсолютно детерминированы и идемпотентны.
- **Тесты и регрессии:**
  Все 4108 тестов монорепозитория проходят успешно (0 упавших, 1 пропущен по условию отсутствия живой БД). Линтер (`eslint .`) и проверка типов (`npx tsc --noEmit`) чистые (0 ошибок). Отсутствуют отключенные тесты (`skip`, `fails`, `todo`).
  **Замечания:** В `count-query.test.ts` обнаружены условные (вакуумные) ассерты в тестах на SQL-инъекции (`if (isOk) ... else expect(isErr).toBe(true)`), а также размытые проверки кодов и полей ошибок через массивы альтернатив (`['whereEquals', 'where']`, `['column_not_allowed', 'field_not_allowed']`). В `buildCountQuery` обнаружено расхождение в обработке `whereEquals: null` по сравнению с `buildSelectQuery`.

### Сводная таблица находок:

| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **CONDITIONAL-INJECTION-ASSERTIONS** | Тесты / Вакуумные проверки | Условный ассерт `if (isOk(res)) { ... } else { expect(isErr(res)).toBe(true); }` в тестах на SQL-инъекции таблицы и колонок: тавтологичный `else` делает тест зелёным при любом сбое валидатора | `packages/db/tests/count-query.test.ts:525-535, 537-548` | **Low** | Подтверждено |
| **WEAK-VALIDATION-ASSERTIONS** | Тесты / Ослабленные контракты | Размытые ассерты в тестах `count-query.test.ts`: приём массивов альтернатив для `field` и `reason` (`['whereEquals', 'where']`, `['column_not_allowed', 'field_not_allowed']`, `['whereEquals', 'where', 'column', 'columns']`), а также пропуск проверки имени поля при пустой таблице | `packages/db/tests/count-query.test.ts:31-41, 308-320, 468-471, 500-503` | **Low** | Подтверждено |
| **WHERE-EQUALS-NULL-INCONSISTENCY** | Контракт / Согласованность API | `buildSelectQuery` и `buildWhereEquals` принимают `whereEquals: null` как пустой фильтр, а `buildCountQuery` отклоняет его с ошибкой `whereEquals: invalid_type` | `packages/db/src/count-query.ts:41-45`, `packages/db/src/where-equals.ts:37-39` | **Low** | Подтверждено |
| **DOUBLE-VALIDATION-OVERHEAD** | Архитектура / Производительность | Двойной проход валидации колонок `whereEquals` (ручной цикл кодера с созданием двух `Set` перед вызовом `buildWhereEquals`, где цикл и аллокации `Set` повторяются) | `packages/db/src/count-query.ts:47-65` | **Info** | Подтверждено |
| **SCALAR-ENTITY-NO-CHAR-RESTRICTION** | Валидация / Краевые случаи | Имя `entity` в `buildEntitySchema` проверяется только на непустую строку и отсутствие краевых пробелов; управляющие символы (`\0`) и произвольные разделители не валидируются | `packages/core/src/entity-schema.ts:49-51` | **Info** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Проверено:**
  - `packages/core/src/entity-schema.ts`
  - `packages/core/tests/entity-schema.test.ts`
  - `packages/db/src/count-query.ts`
  - `packages/db/tests/count-query.test.ts`
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. В изменённых модулях ядра и БД операции с плавающей запятой (`number`, `parseFloat`, `toFixed`, `Math.round`) не применяются для денежных величин или финансовых расчётов.
  2. В `packages/core/src/entity-schema.ts`:
     - Модуль строит дескриптор сущности. При наличии полей с `type: 'money'` валидация делегируется в `validateFieldDefinition`, где значение по умолчанию (`defaultValue`) валидируется и парсится через `coerceFieldValue` с регулярным выражением `/^[+-]?\d+$/` в целочисленные минорные единицы `bigint`.
     - Тесты `packages/core/tests/entity-schema.test.ts` (строки 27-31, 335-339, 748) проверяют построение схем с денежными полями (`type: 'money'`), дефолтные значения принимаются строго строковыми представлениями целых минорных единиц (`defaultValue: '0'`).
  3. В `packages/db/src/count-query.ts`:
     - Функция является генератором текста SQL-запроса (`SELECT COUNT(*) FROM ...`) и не выполняет агрегаций в JavaScript. Подсчёт выполняется на стороне PostgreSQL, где `COUNT(*)` возвращает 64-битный целый тип (`bigint`/`int8`).
     - Единственная числовая операция — смещение индекса плейсхолдера при вызове `buildWhereEquals(..., 1)`, где для защиты от переполнения внутри `buildWhereEquals` используется `BigInt(start) + BigInt(columns.length) - 1n > MAX_SAFE_INTEGER_BIGINT`.

---

## 3. Изоляция арендаторов, RLS, SQL-инъекции, секреты, отражение ввода

- **Проверено:**
  - `packages/core/src/entity-schema.ts`
  - `packages/db/src/count-query.ts`
  - Тесты обоих пакетов и дифф служебных файлов
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. **Защита от SQL-инъекций:**
     - В `buildCountQuery` имя таблицы валидируется через `quoteQualifiedIdentifier`. Запрещены управляющие символы (байты `<= 0x1F`, включая `\0`), пустые части идентификатора, цепочки более 3 частей (`a.b.c.d`), а также части длиннее 63 байт. Любые двойные кавычки экранируются через дублирование (`""`).
     - Колонки из `whereEquals` проверяются на строгое совпадение с белым списком `allowedColumns` через `allowedSet.has(col)`. Не прошедшие проверку имена отвергаются до сборки SQL.
     - Экранирование колонок выполняется функцией `quoteIdentifier`. Все значения параметров подставляются только через нумерованные плейсхолдеры `$1, $2, ...`. Конкатенация значений в сырой SQL отсутствует.
  2. **Изоляция арендаторов (Multi-tenancy / RLS):**
     - Функция `buildCountQuery` спроектирована по единому контракту с `buildSelectQuery`. Ограничения многоарендности (например, обязательное включение `'tenant_id'` в условия выборки) применяются вызывающим слоем одинаково как к выборке строк, так и к их общему подсчёту. Это гарантирует, что пагинация («страница 1 из N») не станет источником утечки информации о строках других арендаторов.
  3. **Секреты в коде и тестах:**
     - Поиск по регулярным выражениям ключей, токенов, паролей и хэшей в диффе не выявил утечек чувствительных данных.
  4. **Защита от отражения ввода (No Reflected Input):**
     - В `buildEntitySchema`: все ошибки валидации конструируются через вспомогательную функцию `fail(field, reason)`, принимающую строковые литералы: `'entity'`, `'systemFields'`, `'customFields'` и причины `'invalid_value'`, `'invalid_type'`, `'empty'`, `'invalid_definition'`, `'shadows_system_field'`, `'duplicate_key'`. Имена кастомных полей клиентов или их значения не включаются в ошибки.
     - В `buildCountQuery`: ошибки валидации строго ограничены полями `'spec'`, `'allowedColumns'`, `'whereEquals'`, `'identifier'` и причинами `'invalid_type'`, `'column_not_allowed'`, `'duplicate_column'`, `'invalid_char'`, `'empty_part'`, `'too_many_parts'`. Пользовательские строки и названия колонок не попадают ни в `details`, ни в `message`.
     - Тесты `packages/core/tests/entity-schema.test.ts:657-690` и `packages/db/tests/count-query.test.ts:570-597` явно проверяют, что `details` содержит строго `['field', 'reason']` и не содержит сырых секретных ключей.
  5. **Прототипная безопасность:**
     - В `buildEntitySchema` проверка элементов массивов выполняется через `hasOwn(target, i)`. Свойства объектов схем читаются через `hasOwn` в `validateFieldDefinition`. Тесты на строках 692–723 подтверждают устойчивость к `Object.create(null)` и прототипному загрязнению.
     - В `buildCountQuery` свойства объекта спецификации читаются безопасно; вызов с `Object.create(null)` проверен тестом на строках 640–648.

---

## 4. Локали, часовые пояса и детерминизм

- **Проверено:**
  - `packages/core/src/entity-schema.ts`
  - `packages/db/src/count-query.ts`
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. **Детерминированная сортировка без `localeCompare`:**
     - В `buildEntitySchema` сортировка кастомных полей реализована строго по кодовым точкам:
       ```ts
       const sortedCustomFields = [...customFieldList].sort((a, b) =>
         a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
       );
       ```
     - В отличие от `localeCompare`, порядок полей не зависит от `LC_ALL`, системного языка хоста или версии Unicode в среде выполнения. Схема, сгенерированная на сервере в любой точке мира, идентична до байта.
  2. **Отсутствие зависимости от часовых поясов:**
     - В изменённых файлах отсутствуют вызовы `Date.now()`, `new Date()`, `getTimezoneOffset()` или форматирование дат через `Intl.*`.
  3. **Идемпотентность и иммутабельность:**
     - `buildEntitySchema` выполняет рекурсивную глубокую заморозку результата через `deepFreeze`, гарантируя, что потребители не могут мутировать схему или порядок её полей. Входные массивы и объекты не мутируются (проверено тестами строк 584–640).
     - Повторные вызовы с одинаковыми входными параметрами возвращают идентичные схемы (`entity-schema.test.ts:725-738`).

---

## 5. Тесты, регрессии и вакуумные проверки

- **Проверено:**
  - `packages/core/tests/entity-schema.test.ts` (36 тестов, 790 строк)
  - `packages/db/tests/count-query.test.ts` (47 тестов, 654 строки)
- **Статус:** **Замечания по качеству ассертов в `count-query.test.ts`.**
- **Детали проверки:**
  1. В сьютах отсутствуют закомментированные проверки, `skip`, `it.fails`, `it.todo`.
  2. В `packages/core/tests/entity-schema.test.ts` проверки реализованы на исключительно высоком уровне строгости: каждый тест валидирует точные структуры `{ field, reason }`, проверяет заморозку каждого уровня объекта, иммутабельность входных данных и детерминизм.
  3. В `packages/db/tests/count-query.test.ts` выявлены две проблемы качества тестового покрытия:
     - **Вакуумный условный ассерт (Находка 1):** В тестах на экранирование SQL-инъекций (строки 525–548) написан условный блок `if (isOk(res)) { ... } else { expect(isErr(res)).toBe(true); }`. При любой поломке валидатора тест пойдёт в ветку `else` и останется зелёным, так как `isErr(res)` тривиально истинно при `!isOk(res)`.
     - **Ослабленный проверочный хелпер (Находка 2):** Хелпер `assertValidationError` (строки 31–41) поддерживает проверку через `toContain` для массивов допустимых полей и причин. Тестер воспользовался этим для покрытия расхождений между спецификацией FND-DB-6 (`field: 'whereEquals'`, `reason: 'column_not_allowed'`) и реализацией соседнего `buildWhereEquals` (`field: 'where'`, `reason: 'field_not_allowed'`), передавая массивы `['whereEquals', 'where']` и объединения из четырёх полей `['whereEquals', 'where', 'column', 'columns']`.

---

## 6. Детальный разбор находок

### CONDITIONAL-INJECTION-ASSERTIONS: Условные вакуумные ассерты в тестах на SQL-инъекции
- **Категория:** Тесты / Вакуумные проверки (Vacuum assertions)
- **Файл:строка:** `packages/db/tests/count-query.test.ts:525-535, 537-548`
- **Суть:**
  В тестах `packages/db/tests/count-query.test.ts` на строках 525–548:
  ```ts
  it('safely quotes table name with SQL injection attempt', () => {
    const spec: CountQuerySpec = {
      table: 'users"; DROP TABLE employees; --',
      allowedColumns: ['id'],
    };
    const res = buildCountQuery(spec);
    if (isOk(res)) {
      expect(res.value).toContain('"users""; DROP TABLE employees; --"');
      expect(res.value.startsWith('SELECT COUNT(*) FROM "users""; DROP TABLE employees; --"')).toBe(true);
    } else {
      expect(isErr(res)).toBe(true);
    }
  });
  ```
  И аналогично для колонки:
  ```ts
  it('safely quotes whereEquals column with SQL injection attempt', () => {
    const injectionCol = 'col" OR 1=1 --';
    const spec: CountQuerySpec = {
      table: 'users',
      allowedColumns: [injectionCol],
      whereEquals: [injectionCol],
    };
    const res = buildCountQuery(spec);
    if (isOk(res)) {
      expect(res.value).toContain('"col"" OR 1=1 --"');
      expect(res.value).toContain('$1');
    } else {
      expect(isErr(res)).toBe(true);
    }
  });
  ```
  Тест ветвится: если результат `Ok`, проверяется корректное экранирование; если `Err`, выполняется ассерт `expect(isErr(res)).toBe(true)`.
  Однако внутри блока `else` выражение `isErr(res)` истинно всегда (по определению типа `Result`). Соответственно, если при рефакторинге или регрессии `buildCountQuery` вернёт `Err` с абсолютно любой причиной (например, аварийный сбой `spec: invalid_type`), тест перейдёт в ветку `else`, успешно завершится и останется зелёным.
- **Сценарий отказа:**
  1. В `quoteQualifiedIdentifier` вносится правка, случайно ломающая разбор строк с символом `;` или `--` (возврат ошибки `identifier: invalid_char`).
  2. Вызов `buildCountQuery` возвращает `Err(ValidationError)`.
  3. Тест выполняет ветку `else`: `expect(isErr(res)).toBe(true)` проходит.
  4. Тестовый сьют остаётся полностью зелёным, скрывая регрессию и неспособность системы безопасно экранировать нестандартные идентификаторы.
- **Рекомендация:**
  Заменить условный ассерт на строгий детерминированный вызов:
  `assertOk(res, 'SELECT COUNT(*) FROM "users""; DROP TABLE employees; --"');`
- **Уверенность:** Подтверждено.
- **Severity:** **Low**.

---

### WEAK-VALIDATION-ASSERTIONS: Ослабленные ассерты контракта ошибок в тестах `count-query.test.ts`
- **Категория:** Тесты / Ослабленный контракт валидации
- **Файл:строка:**
  - `packages/db/tests/count-query.test.ts:31-41`
  - `packages/db/tests/count-query.test.ts:308-320`
  - `packages/db/tests/count-query.test.ts:468-471, 480-483, 492-495, 500-503, 513-516`
- **Суть:**
  В хелпере тестирования `assertValidationError` тестер реализовал нечёткое сопоставление полей и причин через массивы:
  ```ts
  if (Array.isArray(expected.field)) {
    expect(expected.field).toContain(field);
  } else {
    expect(field).toBe(expected.field);
  }
  ```
  Это привело к серии ослабленных проверок:
  1. Строки 468–471:
     ```ts
     assertValidationError(buildCountQuery(spec), {
       field: ['whereEquals', 'where'],
       reason: ['column_not_allowed', 'field_not_allowed'],
     });
     ```
     В ТЗ FND-DB-6 п. 4 чётко зафиксировано: `{field:'whereEquals', reason:'column_not_allowed'}`. Тест допускает 4 различные комбинации поля и причины.
  2. Строки 500–503:
     ```ts
     assertValidationError(buildCountQuery(spec), {
       field: ['whereEquals', 'where', 'column', 'columns'],
       reason: 'duplicate_column',
     });
     ```
     Допускаются 4 разных варианта имени поля ошибки для дубликата колонки.
  3. Строки 308–320: в тестах на пустую и состоящую из пробелов таблицу свойство `field` вообще не передано в `expected`, из-за чего проверяется только `reason: ['empty', 'empty_part']`, а имя поля игнорируется.
- **Сценарий отказа:**
  Кодер фактически выполнил требования ТЗ и вернул точные `{ field: 'whereEquals', reason: 'column_not_allowed' }` и `duplicate_column`. Однако если при последующем рефакторинге разработчик удалит обёртку в `count-query.ts` и вернёт сырую ошибку `buildWhereEquals` (`field: 'where', reason: 'field_not_allowed'`), ослабленные тесты не заметят регрессии контракта API.
- **Рекомендация:**
  Зафиксировать в тестах точные ожидаемые литералы:
  `{ field: 'whereEquals', reason: 'column_not_allowed' }`,
  `{ field: 'whereEquals', reason: 'duplicate_column' }`,
  `{ field: 'identifier', reason: 'empty_part' }`.
- **Уверенность:** Подтверждено.
- **Severity:** **Low**.

---

### WHERE-EQUALS-NULL-INCONSISTENCY: Несогласованность обработки `whereEquals: null` между `buildCountQuery` и `buildSelectQuery`
- **Категория:** Контракт / Согласованность API
- **Файл:строка:**
  - `packages/db/src/count-query.ts:41-45`
  - `packages/db/src/where-equals.ts:37-39`
  - `packages/db/src/select-query.ts:60-66`
- **Суть:**
  Вспомогательная функция `buildWhereEquals`, на которой базируется генерация условий в `@krona/db`, явно разрешает передачу `null`:
  ```ts
  if (columns === undefined || columns === null || (Array.isArray(columns) && columns.length === 0)) {
    return ok('');
  }
  ```
  Благодаря этому `buildSelectQuery` при получении объекта спецификации с `whereEquals: null` успешно генерирует запрос без секции `WHERE`.
  В `buildCountQuery` валидация `whereEquals` реализована так:
  ```ts
  if (s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
  ```
  Если передать `whereEquals: null`, условие `s.whereEquals !== undefined` истинно, а `Array.isArray(null)` ложно. Функция возвращает отказ `whereEquals: invalid_type`.
  Хотя в TypeScript-типе `whereEquals?: readonly string[]` значение `null` отсутствует, на практике в динамическом рантайме (API, JSON-десериализация параметров запросов) `null` часто используется вызывающим кодом как значение отсутствующего фильтра. Возникает расхождение: один и тот же объект спецификации принимается `buildSelectQuery`, но отвергается `buildCountQuery`.
- **Сценарий отказа:**
  1. В контроллере списка сущностей формируется общая спецификация:
     ```ts
     const spec = {
       table: 'crm.deals',
       allowedColumns: ['id', 'status'],
       whereEquals: filterParams.status ? [filterParams.status] : null,
     };
     ```
  2. Вызов `buildSelectQuery(spec)` возвращает валидный SQL: `SELECT "id", "status" FROM "crm"."deals"`.
  3. Вызов `buildCountQuery(spec)` для пагинации падает с `Err(ValidationError: whereEquals / invalid_type)`.
  4. Запрос к API списка сущностей завершается ошибкой 400/500 при отсутствии активного фильтра.
- **Рекомендация:**
  Привести условие в `count-query.ts` в соответствие с `buildWhereEquals`:
  ```ts
  if (s.whereEquals !== undefined && s.whereEquals !== null) { ... }
  ```
- **Уверенность:** Подтверждено.
- **Severity:** **Low**.

---

### DOUBLE-VALIDATION-OVERHEAD: Двойной проход валидации колонок `whereEquals` в `buildCountQuery`
- **Категория:** Архитектура / Производительность
- **Файл:строка:** `packages/db/src/count-query.ts:47-65`
- **Суть:**
  В `buildCountQuery` на строках 47–60 выполняется предварительная проверка:
  ```ts
  const allowedSet = new Set(s.allowedColumns);
  const seen = new Set<string>();
  for (let i = 0; i < s.whereEquals.length; i++) {
    const col = s.whereEquals[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
    }
    if (seen.has(col)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
    }
    seen.add(col);
  }
  ```
  После успешного прохождения этого цикла на строке 61 вызывается:
  ```ts
  const whereResult = buildWhereEquals(s.whereEquals as readonly string[], s.allowedColumns as readonly string[], 1);
  ```
  Внутри `buildWhereEquals` (строки 49–62 `where-equals.ts`) заново создаются те же самые `allowedSet = new Set(allowed)` и `seen = new Set<string>()`, и выполняется точно такой же цикл проверки `allowedSet.has(col)` и `seen.has(col)`.
  Причина этого дублирования — несогласованность кодов ошибок: `buildWhereEquals` возвращает `{ field: 'where', reason: 'field_not_allowed' }`, а ТЗ FND-DB-6 потребовало `{ field: 'whereEquals', reason: 'column_not_allowed' }`.
- **Сценарий отказа:**
  Прямого функционального отказа нет, но на каждый вызов генератора запросов создаются 4 объекта `Set` вместо 2 и выполняется двукратный обход массивов.
- **Рекомендация:**
  Унифицировать контракт ошибок в `buildWhereEquals` либо передавать в него параметр поля/контекста, чтобы избежать дублирования проверок.
- **Уверенность:** Подтверждено.
- **Severity:** **Info**.

---

### SCALAR-ENTITY-NO-CHAR-RESTRICTION: Отсутствие проверки формата идентификатора `entity` в `buildEntitySchema`
- **Категория:** Валидация / Краевые случаи
- **Файл:строка:** `packages/core/src/entity-schema.ts:49-51`
- **Суть:**
  В `buildEntitySchema` имя сущности проверяется условием:
  ```ts
  if (typeof entity !== 'string' || entity.length === 0 || entity.trim() !== entity) {
    return fail('entity', 'invalid_value');
  }
  ```
  Это строго следует пункту 1 ТЗ FND-CORE-1 («непустая строка без пробелов по краям»). Однако, в отличие от ключей полей (`KEY_RE = /^[a-z][a-z0-9_]{0,62}$/`), имя сущности не валидируется на допустимый набор символов. В результате строки вида `"order\0"`, `"crm.deals"`, `"my entity"` (с внутренним пробелом) или спецсимволы успешно формируют схему.
- **Сценарий отказа:**
  Модуль передаёт схему с именем `entity: "user\0table"`. Схема создаётся успешно, но при попытке использовать её имя для генерации SQL (`buildCountQuery({ table: schema.entity })`) вызов падает с ошибкой `identifier: invalid_char` на этапе обращения к БД, а не на этапе инициализации схемы.
- **Рекомендация:**
  В последующих задачах ядра специфицировать формат имени сущности (например, регулярное выражение вида `^[a-zA-Z0-9_.-]+$`).
- **Уверенность:** Подтверждено.
- **Severity:** **Info**.

---

## 7. Заключение и вердикт

Влитые PR #276 (FND-CORE-1) и PR #277 (FND-DB-6) выполнены качественно и решают ключевые задачи рантайма Entity Engine и слоя работы с базой данных:
- В `buildEntitySchema` надёжно решена проблема затенения системных полей кастомными (`shadows_system_field`), обеспечен детерминированный порядок полей на любых машинах без зависимости от локали хоста, гарантирована prototype-safety (`hasOwn`) и глубокая иммутабельность схемы (`deepFreeze`).
- В `buildCountQuery` обеспечена генерация безопасного динамического SQL подсчёта строк под теми же условиями и фильтрами, что и выборка данных, предотвращая утечки данных между арендаторами и SQL-инъекции.
- Полный тестовый сьют репозитория (4108 тестов) и статический анализ (`eslint`, `tsc`) зелёные. Финансовые инварианты (`bigint`/минорные единицы, отсутствие `number`/`parseFloat`/`toFixed`) строго соблюдены.

**Рекомендации для следующих итераций:**
1. **Устранить вакуумные ассерты в `count-query.test.ts`:** Заменить условные блоки `if (isOk) ... else expect(isErr).toBe(true)` в тестах на SQL-инъекции на строгие проверки `assertOk`.
2. **Сделать ассерты контракта ошибок точными:** В `assertValidationError` отказаться от массивов допустимых вариантов и требовать точного совпадения `{ field: 'whereEquals', reason: 'column_not_allowed' }` и `duplicate_column`.
3. **Унифицировать обработку `whereEquals: null`:** Допустить `null` в `buildCountQuery` аналогично `buildWhereEquals` и `buildSelectQuery`.
