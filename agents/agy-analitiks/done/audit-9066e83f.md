# Пост-мерж аудит: 9066e83f (agy-analitiks)

- **Диапазон аудита:** `49f2acf01921a430b38918ea4c4a607fde9e21b0..9066e83fac7e3ac37ffa034e365ff28459f1ca38`
- **Короткий SHA:** `9066e83f`
- **Merge commit:** `9066e83` Merge pull request 'feat(db): buildUpsertQuery (FND-DB-5)' (#265) from pair2/upsert-query into main
- **Затронутые файлы:**
  - `packages/db/src/write-query.ts` (+136, -3 строк) — реализация `buildUpsertQuery`, интерфейс `UpsertQuerySpec`, расширение общих хелперов `validateColumns` и `validateReturning` для опционального `allowedSet`
  - `packages/db/src/index.ts` (+2 строки) — экспорт `buildUpsertQuery` и типа `UpsertQuerySpec`
  - `packages/db/tests/write-query.test.ts` (+674 строки) — 37 новых модульных тестов для `buildUpsertQuery`
  - `agents/pair2/coder-inbox/FND-DB-5-upsert-query.md` (удален)
  - `agents/pair2/done/FND-DB-5-upsert-query.md` (перенесен в `done` с отчётами кодера и тестера)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `49f2acf..9066e83` вошел PR #265 (задача **FND-DB-5**, полоса `pair2`), реализующий функцию `buildUpsertQuery` в пакете `@krona/db` для безопасного построения параметризованных запросов идемпотентной вставки/обновления (`INSERT ... ON CONFLICT ... DO UPDATE SET ...` / `DO NOTHING`) в рантайме ядра Entity Engine.

### Ключевые результаты проверки:

1. **Деньги и количества (Money & Precision):** **Чисто.** Построитель запросов не выполняет числовых преобразований и не оперирует суммами на уровне JavaScript. Значения не встраиваются в SQL-строку, а передаются через плейсхолдеры параметров `$1, $2, ...`. Минорные единицы и `bigint` сохраняются в неизменном виде на пути исполнения вызывающим кодом.
2. **Безопасность, RLS, SQL-инъекции, секреты, отражение ввода:** **Чисто.** Идентификаторы (`table`, `columns`, `conflictColumns`, `updateColumns`, `returning`) экранируются через существующие функции `quoteQualifiedIdentifier` и `quoteIdentifier` с экранированием двойных кавычек (`""`), проверкой недопустимых символов (ASCII 0x00..0x1F) и лимита длины в 63 байта. Значения обновляемых колонок в `DO UPDATE SET` берутся строго из таблицы `EXCLUDED`, исключая дублирование параметров или инъекции. Ошибки валидации возвращают исключительно статические пары `{ field, reason }`, пользовательский ввод не отражается. Секретов в диффе нет. Поддерживаются составные уникальные ключи (`tenant_id`, `key`), необходимые для RLS и мультитенантности.
3. **Локали и часовые пояса:** **Чисто.** Код не содержит UI-строк, зависимости от системного времени или часового пояса отсутствуют. Сравнения строк строгие, без использования `localeCompare` или `Intl`.
4. **Регрессии и качество тестов (вакуумные проверки):** **Чисто.** Монорепозиторий полностью зелёный: все 134 тестовых файла (3899 тестов passed, 0 failed, 1 штатный skip в `apps/admin`). Линтер (`eslint .`) и проверка типов (`tsc --noEmit`) без единой ошибки. Все 37 новых тестов содержат глубокие и строгие ассерты (проверка полного текста SQL, точного состава `parameterOrder`, подсчет плейсхолдеров regex-выражениями, валидация заморозки `Object.isFrozen`, проверка отсутствия утечек секретов в деталях ошибок). Вакуумных тестов, фиктивных `expect(...).toBeDefined()` или подавленных ошибок не обнаружено.
5. **Замечания и наблюдения:** Зафиксированы 3 архитектурно-контрактных наблюдения уровня **Info** (не блокирующие приёмку):
   - Асимметрия кода ошибки: при несовпадении с белым списком `conflictColumns` возвращает `column_not_allowed` (строго по ТЗ п. 3), тогда как `columns` и `returning` возвращают `field_not_allowed`.
   - `conflictColumns` не валидируется на обязательное вхождение в `columns` (в отличие от `updateColumns`). В PostgreSQL это допустимый синтаксис (например, если колонка имеет `DEFAULT`), однако прикладной логике следует учитывать, что отсутствие конфликтной колонки в `columns` может приводить к неожиданным результатам при вставке.
   - При опущенном `allowedColumns` нестроковый элемент в `columns` (например, `[123]`) генерирует ошибку `field_not_allowed`, а не `invalid_type`, что является унаследованным поведением `validateColumns` из FND-DB-2.

---

### Сводная таблица находок:

| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **DB-ERR-REASON-ASYMMETRY** | Контракт / Именование | Код причины отказа для белого списка в `conflictColumns` назван `column_not_allowed` (по ТЗ п. 3), тогда как в `columns` и `returning` используется `field_not_allowed` | `write-query.ts:272` | **Info** | Подтверждено |
| **CONFLICT-COLS-NOT-IN-COLUMNS** | Архитектура / Логика | Спецификация и реализация не требуют вхождения `conflictColumns` в список `columns`, допуская валидный SQL с пропущенным ключом конфликта при вставке | `write-query.ts:260-285` | **Info** | Подтверждено |
| **NON-STRING-COL-LEGACY-REASON** | Контракт / Краевой случай | Нестроковый элемент массива `columns` при отсутствии `allowedColumns` возвращает `field_not_allowed` вместо `invalid_type` (унаследовано из FND-DB-2) | `write-query.ts:71` | **Info** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- **Требование:** Целые минорные единицы / рациональные числа на `bigint`; никаких `number`/`parseFloat`/`toFixed` на денежном пути.
- **Анализ реализации:**
  - Пакет `packages/db` является генератором структурированного динамического SQL и не обрабатывает полезную нагрузку значений (data payload).
  - В файле `packages/db/src/write-query.ts` для функции `buildUpsertQuery` математические операции с плавающей точкой (`Number()`, `parseFloat()`, `toFixed()`, `Math.*`) отсутствуют.
  - Все значения передаются в базу данных через параметризованные плейсхолдеры `$1, $2, ..., $N`, генерируемые функцией `buildValuesPlaceholders`.
  - Сама функция `buildValuesPlaceholders` оперирует исключительно индексами параметров, применяя проверку переполнения через `BigInt`:
    ```ts
    // packages/db/src/values-placeholders.ts:41-45
    const startBig = BigInt(start);
    const rowsBig = BigInt(rows);
    const colsBig = BigInt(columns);
    const totalPlaceholders = rowsBig * colsBig;
    const maxPlaceholder = startBig + totalPlaceholders - 1n;
    ```
  - Значения сумм и цен при выполнении запроса передаются вызывающим кодом (Entity Engine) непосредственно драйверу базы данных в виде строковых минорных единиц либо `bigint`, исключая любые искажения точности на денежном пути.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Чисто.
- **Секреты в диффе:** В диффе отсутствуют учетные данные, API-ключи, пароли или токены. Тестовый литерал `'SUPER_SECRET_PAYLOAD_ABCXYZ'` (строка 1449 `write-query.test.ts`) используется исключительно для проверки неотражения конфиденциальных данных в ошибках.
- **SQL-инъекции и экранирование:**
  - Таблица валидируется и экранируется через `quoteQualifiedIdentifier(s.table)`: проверяются составные части схемы (`"schema"."table"`), экранируются внутренние двойные кавычки (`""`), отсекаются нестроковые типы, пустые сегменты, превышение лимита частей (> 3) и символы управления ASCII (0x00..0x1F).
  - Каждая колонка во всех секциях (`columns`, `conflictColumns`, `updateColumns`, `returning`) валидируется через `quoteIdentifier`: экранируются внутренние кавычки, проверяется длина (не более 63 байт) и отсутствие символов управления.
  - В секции `DO UPDATE SET` значения формируются строго через `EXCLUDED."column"`, предотвращая внедрение выражений или рассинхронизацию параметров:
    ```ts
    // packages/db/src/write-query.ts:316
    quotedUpdateClauses.push(`${quoteResult.value} = EXCLUDED.${quoteResult.value}`);
    ```
  - Исключена возможность SQL-инъекции через спецсимволы (точки внутри имен колонок `"data.payload"`, кавычки `"we""ird"`), что подтверждено тестами строк 1484-1534.
- **Отражение непроверенного ввода (No Reflected Input):**
  - Все ошибки возвращаются в формате `Result<BuiltQuery, ValidationError>`.
  - Экземпляры `ValidationError` содержат только структурные поля `{ field, reason }`. Имена некорректных колонок, сырые значения параметров и пользовательские пейлоады не конкатенируются в текст ошибки и не попадают в свойство `details`. Это подтверждено тестом:
    ```ts
    // packages/db/tests/write-query.test.ts:1448-1463
    const secretPayload = 'SUPER_SECRET_PAYLOAD_ABCXYZ';
    const spec = {
      table: 'users',
      columns: ['id', secretPayload],
      conflictColumns: ['id'],
      updateColumns: [secretPayload],
      allowedColumns: ['id'],
    };
    const res = untypedUpsert(spec);
    expect(isErr(res)).toBe(true);
    if (isErr(res)) {
      const serialized = JSON.stringify(res.error);
      expect(serialized).not.toContain(secretPayload);
    }
    ```
- **Изоляция арендаторов и RLS:**
  - `buildUpsertQuery` полностью поддерживает составные уникальные ключи (`conflictColumns: ['tenant_id', 'setting_key']`), что является обязательным требованием для таблиц с партиционированием и мультиарендной изоляцией по `tenant_id`.
  - При выполнении запросов PostgreSQL RLS применяет политики `FOR INSERT` и `FOR UPDATE` прозрачно благодаря стандартному синтаксису `INSERT ... ON CONFLICT DO UPDATE`.
- **Иммутабельность и Prototype Safety:**
  - Результат работы заморожен: `Object.isFrozen(builtQuery)` и `Object.isFrozen(builtQuery.parameterOrder)`.
  - Массивы входного `spec` не мутируются.
  - Входные объекты с чистым прототипом (`Object.create(null)`) обрабатываются корректно без выброса исключений.
  - Внутри алгоритма проверки дубликатов и принадлежности белым спискам используются экземпляры `Set<string>`, защищенные от Prototype Pollution.

---

## 4. Локали, таймзоны и окружение хоста

- **Статус:** Чисто.
- **Интерфейсные строки:** Изменения касаются исключительно пакета `@krona/db` (SQL Query Builder). Пользовательские интерфейсные сообщения и словари локалей (`locales/ru`, `locales/en`) не затрагиваются.
- **Временные пояса и часы хоста:**
  - Вызовы `Date`, `setTimeout`, `Intl` или чтение системных таймзон отсутствуют.
  - Генерация SQL-запросов и списков параметров полностью детерминирована и не зависит от переменных окружения `LANG`, `LC_ALL` или `TZ`.
- **Строковые сравнения:**
  - Проверка принадлежности и дедупликация колонок выполняются через методы `Set.prototype.has()`, использующие посимвольное бинарное сравнение `SameValueZero`.
  - `localeCompare` и зависящие от локали сортировки не применяются. Порядок параметров в `parameterOrder` строго воспроизводит порядок исходного массива `columns`.

---

## 5. Регрессии и вакуумные тесты

- **Статус:** Чисто.
- **Результаты общего прогона:**
  - `vitest run` — **134 passed**, 1 skipped (штатный пропуск `apps/admin`), **3899 тестов passed**, 0 failures.
  - `eslint .` — 0 ошибок, 0 предупреждений.
  - `tsc --noEmit` — 0 ошибок типов.
  - Существующие тесты для `buildInsertQuery` и `buildUpdateQuery` (61 тест) проходят без единого сбоя.
- **Анализ качества новых тестов (37 тестов):**
  - **Отсутствие проглоченных ошибок:** В тестах нет пустых блоков `try/catch`. Во всех сценариях валидации ошибок используется хелпер `assertValidationError`, гарантирующий проверку `isErr(res) === true`, валидность типа `ValidationError`, кода ошибки `VALIDATION_ERROR`, а также точное соответствие `field` и `reason`.
  - **Отсутствие вакуумных ассертов:**
    - Все позитивные тесты генерации SQL используют `assertOk`, проверяющий строгое равенство полной результирующей строки SQL (`expect(result.value.sql).toBe(...)`), точное совпадение порядка колонок в `parameterOrder` (`toEqual`), а также факт заморозки (`Object.isFrozen`).
    - В тесте плейсхолдеров (строки 1309-1324) применен поиск через регулярное выражение `/\$\d+/g` с проверкой совпадения точного количества плейсхолдеров с длиной `parameterOrder`, а также точный массив найденных плейсхолдеров `['$1', '$2', '$3', '$4']`.
    - В тесте `DO UPDATE SET` (строки 1327-1342) строго проверяется, что значения берутся исключительно из `EXCLUDED`, и плейсхолдеры для апдейта (например, `$4`) не создаются.
    - В тесте очистки параметров (строки 1344-1359) явно проверяется отсутствие колонок из `conflictColumns` и `returning` в массиве `parameterOrder`.
  - **Отсутствие пропусков:** Конструкции `it.skip`, `it.todo`, `it.fails` в новом тестовом наборе не используются.

---

## 6. Замечания и наблюдения (Info)

### 1. DB-ERR-REASON-ASYMMETRY (Асимметрия имени ошибки в белом списке)
- **Файл:строка:** `packages/db/src/write-query.ts:272`
- **Суть:** При проверке колонок на вхождение в `allowedColumns`:
  - в `columns` возвращается `{ field: 'columns', reason: 'field_not_allowed' }`;
  - в `returning` возвращается `{ field: 'returning', reason: 'field_not_allowed' }`;
  - в `conflictColumns` возвращается `{ field: 'conflictColumns', reason: 'column_not_allowed' }`.
- **Контекст:** Разработчик следовал букве ТЗ FND-DB-5 (п. 3: *«если задан allowedColumns, обязана входить в список разрешённых — иначе column_not_allowed»*). Это не является багом реализации, но создает шероховатость в контракте ошибок пакета `@krona/db`.
- **Severity:** Info
- **Уверенность:** Подтверждено

### 2. CONFLICT-COLS-NOT-IN-COLUMNS (Отсутствие проверки вхождения conflictColumns в columns)
- **Файл:строка:** `packages/db/src/write-query.ts:260-285`
- **Суть:** Для `updateColumns` спецификация (п. 4) и код строго проверяют, что каждая обновляемая колонка входит в `columns` (иначе `unknown_column`). Для `conflictColumns` подобная проверка отсутствует.
- **Сценарий:**
  Вызывающий передает:
  ```ts
  buildUpsertQuery({
    table: 'users',
    columns: ['email', 'name'],
    conflictColumns: ['id'], // 'id' отсутствует в columns
    updateColumns: ['name'],
  });
  ```
  Функция возвращает `Ok` с запросом:
  `INSERT INTO "users" ("email", "name") VALUES ($1, $2) ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name"`
  В PostgreSQL такой запрос валиден, если колонка `id` имеет генератор по умолчанию (`SERIAL`, `GENERATED ALWAYS AS IDENTITY` или `DEFAULT`). Однако, если `id` не имеет дефолта, запрос завершится ошибкой СУБД `null value in column "id" violates not-null constraint`.
- **Severity:** Info
- **Уверенность:** Подтверждено

### 3. NON-STRING-COL-LEGACY-REASON (Код ошибки для не-строки в columns)
- **Файл:строка:** `packages/db/src/write-query.ts:71`
- **Суть:** Вспомогательная функция `validateColumns` содержит условие:
  ```ts
  if (typeof col !== 'string' || (allowedSet !== undefined && !allowedSet.has(col))) {
    return err(new ValidationError({ field: 'columns', reason: 'field_not_allowed' }));
  }
  ```
  Если `allowedColumns` не передан (`allowedSet === undefined`), но в `columns` передан нестроковый элемент (например, `columns: [123]`), возвращается `field_not_allowed`, а не `invalid_type`.
- **Контекст:** Поведение унаследовано из FND-DB-2 в соответствии с требованием ТЗ не ломать существующие общие хелперы.
- **Severity:** Info
- **Уверенность:** Подтверждено

---

## 7. Заключение

Merge `9066e83f` (**FND-DB-5: buildUpsertQuery**) выполнен качественно, в строгом соответствии со спецификацией задачи и архитектурными правилами Krona Business Platform. Инварианты безопасности динамического SQL, изоляции параметров, RLS и работы с денежными суммами полностью соблюдены. Критических дефектов, регрессий или вакуумных тестов не выявлено.
