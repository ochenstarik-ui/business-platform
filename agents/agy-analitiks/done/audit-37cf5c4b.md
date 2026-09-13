# Пост-мерж аудит: 37cf5c4b (agy-analitiks)

- **Диапазон аудита:** `2dd8d7be161eb26ffa02891dbf42a9f2668949f1..37cf5c4b00c60b76add4e74405b18633abfc0b7b`
- **Короткий SHA:** `37cf5c4b`
- **Коммиты в диапазоне:**
  - `9c4bffa` feat(db): surface buildSelectQuery (FND-DB-1)
  - `d1e3aef` feat(db): implement buildSelectQuery (FND-DB-1)
  - `d293575` chore(pair4): перенести задачу FND-DB-1 в review с отчётом кодера
  - `3e7b45e` test(db): добавить тесты buildSelectQuery по спецификации FND-DB-1
  - `c95ee8f` chore(pair4): перенести задачу FND-DB-1 в done (гейт пройден)
  - `37cf5c4` (#202) Merge pull request 'feat(db): buildSelectQuery (FND-DB-1)' from pair4/select-query into main
- **Затронутые файлы:**
  - `packages/db/src/select-query.ts` (новый модуль: генератор SELECT-запросов)
  - `packages/db/src/index.ts` (экспорт `buildSelectQuery` и типа `SelectQuerySpec`)
  - `packages/db/tests/select-query.test.ts` (тесты: 45 тест-кейсов)
  - `agents/pair4/done/FND-DB-1-build-select-query.md` (отчёт и спецификация задачи)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В данном мерже влита реализация безопасного динамического построителя запросов `buildSelectQuery` в пакете `@krona/db` (задача `FND-DB-1`, часть фундамента Entity Engine по `docs/FOUNDATION-BUILD-PLAN.md` §2). Реализация переиспользует ранее принятые примитивы квотирования и формирования условий (`quoteQualifiedIdentifier`, `quoteIdentifier`, `buildWhereEquals`, `buildOrderByClause`, `buildLimitOffsetClause`).

В ходе независимого анализа выявлены:
- **DB-1 (Medium): Небезопасный каст `spec.limit as number` и отказ при задании `offset` без `limit`:** В `select-query.ts:80` используется принудительный каст `as number` для параметра `limit`, который при наличии только `offset` (`{ offset: 10 }`) равен `undefined`. Вызов `buildLimitOffsetClause(undefined as any, 10)` приводит к возврату ошибки валидации `ValidationError({ field: 'limit', reason: 'invalid_limit' })`, обвиняющей вызывающий код в невалидном `limit`, хотя `limit` не передавался и по интерфейсу `SelectQuerySpec` является опциональным.
- **DB-2 (Low): Несогласованность названий полей (`field`) в возвращаемых ошибках валидации:** При делегировании проверок во внутренние хелперы ошибки возвращают имена полей исходных функций (`field: 'identifier'`, `field: 'where'`, `field: 'sort'`), а не свойства входной структуры `SelectQuerySpec` (`table`, `whereEquals`, `orderBy`). Тестер обошёл это, опустив проверку `field` в тестах на данные ошибки.
- **DB-3 (Low): Отсутствие валидации `allowedColumns` на массив / непустоту в `buildSelectQuery`:** Если `allowedColumns` не передан или пуст, `buildSelectQuery` возвращает ошибку первой колонки `field_not_allowed`, в то время как соседние билдеры (`whereEquals`, `orderBy`) возвращают `empty_allowed`.
- **Вакуум покрытия:** Тестер проверил кейс «`limit` без `offset`» (подстановка `OFFSET 0`), но полностью упустил кейс «`offset` без `limit`», что скрыло дефект DB-1 от CI.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто (денежный путь не затрагивается).
- **Анализ:**
  - `buildSelectQuery` не выполняет вычислений с валютами, ценами или количествами товаров.
  - Числовые типы `number` используются исключительно для директив пагинации (`limit`, `offset`) и стартового индекса плейсхолдеров (`startIndex: 1`).
  - `buildLimitOffsetClause` строго проверяет целочисленность (`Number.isSafeInteger`) и неотрицательность значений. Числа с плавающей точкой (`parseFloat`, `toFixed`, дробные значения) отсутствуют.

---

## 3. Изоляция арендаторов, RLS, SQL-инъекции, отражение ввода, секреты

### 3.1. SQL-инъекции
- **Статус:** Защищено.
- **Анализ:**
  - Имя таблицы валидируется и квотируется через `quoteQualifiedIdentifier(spec.table)`. Имя разбивается по точкам (не более 3 частей), каждая часть квотируется через `quoteIdentifier`. Все внутренние двойные кавычки экранируются удвоением (`""`), управляющие символы (`<= 0x1f`, включая `\0`) отклоняются с `invalid_char`, пустые части — с `empty_part`, идентификаторы длиннее 63 байт — с `too_long`.
  - Имена выбираемых колонок (`columns`) строго сопоставляются с белым списком `allowedColumns` (`allowedSet.has(col)`) и квотируются через `quoteIdentifier`.
  - Условия в `whereEquals` также фильтруются через `allowedColumns`, квотируются, а их значения параметризуются через `$1, $2, ...`.
  - Поля сортировки `orderBy` проверяются по `allowedColumns`, квотируются, а направление сортировки строго нормализуется в `'ASC'` или `'DESC'`.
  - Лимиты и смещения проверяются на `Number.isSafeInteger(n) >= 0` и интерполируются только как безопасные целые числа.
  - Внедрение SQL-кода через идентификаторы, операторы или параметры невозможно.

### 3.2. Отражение непроверенного ввода (Reflected Input)
- **Статус:** Чисто.
- **Анализ:**
  - Ни одна ветка возврата ошибки `ValidationError` не включает в себя сырые строковые данные от пользователя (ни имя таблицы, ни имя недопустимой колонки, ни SQL-инъекционные полезные нагрузки).
  - Тест `select-query.test.ts:567` (`does not reflect user-provided invalid input strings in error reason or field`) подтверждает, что сериализованный объект ошибки не содержит входную строку `sensitive_secret_info_98765`.

### 3.3. Изоляция арендаторов / RLS
- **Статус:** Архитектурное предупреждение.
- **Анализ:**
  - Функция `buildSelectQuery` является низкоуровневым генератором SQL в `@krona/db` и сама по себе **не добавляет автоматическую фильтрацию по `tenant_id`**.
  - Изоляция данных арендаторов возлагается либо на вышестоящий код (обязательное включение `'tenant_id'` в `spec.whereEquals` и передача соответствующего значения аргумента), либо на механизм PostgreSQL Row Level Security (RLS) на уровне соединения (`SET LOCAL app.current_tenant_id`).
  - При построении запросов в Entity Engine разработчики обязаны следить за тем, чтобы сущности арендатора не запрашивались «голым» `buildSelectQuery` без предиката `tenant_id = $n` или активной RLS-сессии.

### 3.4. Секреты в диффе
- **Статус:** Чисто.
- **Анализ:**
  - В диапазоне диффа `2dd8d7be..37cf5c4b` отсутствуют пароли, токены, ключи API и секреты.

---

## 4. Локализация и окружение (Locales & Environment)

- **Статус:** Чисто.
- **Анализ:**
  - Библиотечный код `@krona/db` не содержит пользовательских строк и не взаимодействует с UI. Ошибки типизированы системными кодами (`code: 'VALIDATION_ERROR'`, `reason: string`).
  - Код полностью детерминирован и не зависит от системного часового пояса хоста, переменных локали (`LC_*`) или системного времени.

---

## 5. Регрессии, дефекты и вакуумные тесты

### DB-1. Небезопасный каст `spec.limit as number` и падение при `offset` без `limit`

1. **Суть:**
   Интерфейс `SelectQuerySpec` объявляет `limit` и `offset` как независимые опциональные параметры:
   ```ts
   export interface SelectQuerySpec {
     // ...
     readonly limit?: number;
     readonly offset?: number;
   }
   ```
   В реализации `select-query.ts:78-85`:
   ```ts
   let limitOffsetClause = '';
   if (spec.limit !== undefined || spec.offset !== undefined) {
     const offset = spec.offset === undefined ? 0 : spec.offset;
     const limitResult = buildLimitOffsetClause(spec.limit as number, offset);
     if (!limitResult.ok) {
       return limitResult;
     }
     limitOffsetClause = limitResult.value;
   }
   ```
   Если передан `offset` (например, `offset: 10`), но `limit` опущен (`undefined`), условие `spec.limit !== undefined || spec.offset !== undefined` истинно.
   В строку `buildLimitOffsetClause` через принудительное приведение типа `spec.limit as number` передаётся `undefined`. Функция `buildLimitOffsetClause` валидирует `typeof limit !== 'number'` и возвращает ошибку `ValidationError({ field: 'limit', reason: 'invalid_limit' })`.
   
   В результате:
   - Клиент, вызвавший функцию строго по TypeScript-типам (`offset: 10`), получает ошибку валидации поля `limit`, которое он не передавал.
   - Использование пагинации только через сдвиг `offset` невозможно.
   - Использование `as number` замаскировало от компилятора `tsc` несоответствие типов (`number | undefined` -> `number`).

2. **Файл:строка:**
   - `packages/db/src/select-query.ts:78-85`

3. **Сценарий отказа:**
   ```ts
   // Вызов с валидным сдвигом без лимита
   const spec: SelectQuerySpec = {
     table: 'employees',
     columns: ['id'],
     allowedColumns: ['id'],
     offset: 20,
   };

   const res = buildSelectQuery(spec);
   // res.ok === false
   // res.error === ValidationError {
   //   code: 'VALIDATION_ERROR',
   //   details: { field: 'limit', reason: 'invalid_limit' }
   // }
   ```

4. **Уверенность:** Подтверждено.
5. **Severity:** Medium.
6. **Рекомендация по исправлению:**
   Либо явно потребовать `limit` при наличии `offset`:
   ```ts
   if (spec.offset !== undefined && spec.limit === undefined) {
     return err(new ValidationError({ field: 'limit', reason: 'limit_required_with_offset' }));
   }
   ```
   Либо, если PostgreSQL допускает `OFFSET` без `LIMIT`, формировать клаузу `OFFSET ${offset}` без вызова `buildLimitOffsetClause`, либо передавать соответствующий флаг/дефолт.

---

### DB-2. Несогласованность названий `field` в ошибках валидации между `SelectQuerySpec` и внутренними билдерами

1. **Суть:**
   При ошибках во входных параметрах `spec.table`, `spec.whereEquals` и `spec.orderBy` наружу возвращаются исходные ошибки вспомогательных билдеров, у которых имена полей (`field`) не соответствуют свойствам `SelectQuerySpec`:
   - При невалидном `spec.table` возвращается `field: 'identifier'` (из `quoteQualifiedIdentifier`), а не `field: 'table'`.
   - При невалидном `spec.whereEquals` возвращается `field: 'where'` (из `buildWhereEquals`), а не `field: 'whereEquals'`.
   - При невалидном `spec.orderBy` возвращается `field: 'sort'` (из `buildOrderByClause`), а не `field: 'orderBy'`.
   
   В тестах `packages/db/tests/select-query.test.ts` (строки 140-164, 293-307, 375-377) тестер был вынужден убрать проверку `field` из `assertValidationError`, проверяя только `reason`, чтобы тесты проходили. Для потребителей API это создаёт трудности при автоматическом маппинге ошибок на поля формы или параметры запроса.

2. **Файл:строка:**
   - `packages/db/src/select-query.ts:28, 61, 70`
   - `packages/db/tests/select-query.test.ts:140, 151, 162, 293, 305, 375`

3. **Сценарий отказа:**
   Вызывающий код валидирует параметры HTTP-запроса через `buildSelectQuery`. При ошибке в `whereEquals` клиент получает `{ field: 'where', reason: 'field_not_allowed' }` вместо ожидаемого `{ field: 'whereEquals', reason: 'field_not_allowed' }`.

4. **Уверенность:** Подтверждено.
5. **Severity:** Low.
6. **Рекомендация по исправлению:**
   Маппить поле ошибки к контексту вызывающего метода при всплытии:
   ```ts
   if (!whereResult.ok) {
     return err(new ValidationError({ field: 'whereEquals', reason: whereResult.error.details?.reason ?? 'invalid' }));
   }
   ```

---

### DB-3. Отсутствие явной валидации `allowedColumns` на массив и непустоту в `buildSelectQuery`

1. **Суть:**
   В строке 37:
   ```ts
   const allowedSet = new Set(Array.isArray(spec.allowedColumns) ? spec.allowedColumns : []);
   ```
   Если `spec.allowedColumns` не передан (`undefined`), равен `null` или `[]`, ошибка падает не на этапе проверки конфигурации разрешённых полей (`empty_allowed`), а на первой же колонке из `spec.columns` с текстом `field_not_allowed`. Для сравнения, соседние функции `buildWhereEquals` и `buildOrderByClause` строго проверяют:
   ```ts
   if (!allowed || !Array.isArray(allowed) || allowed.length === 0) {
     return err(new ValidationError({ field: '...', reason: 'empty_allowed' }));
   }
   ```
2. **Файл:строка:**
   - `packages/db/src/select-query.ts:37`
3. **Сценарий отказа:**
   При передаче `{ table: 'users', columns: ['id'], allowedColumns: [] }` возвращается ошибка `{ field: 'columns', reason: 'field_not_allowed' }`, скрывая фундаментальную причину — незаданный/пустой список `allowedColumns`.
4. **Уверенность:** Подтверждено.
5. **Severity:** Low.

---

### 5.1. Анализ тестового покрытия и вакуумных тестов

- Пропусков тестов (`it.skip`, `describe.skip`, `it.fails`) в `packages/db/tests/select-query.test.ts` нет (все 45 тестов выполняются и зелёные).
- Проверка покрытия сценариев:
  - Базовая генерация `SELECT ... FROM`: покрыто (тесты 1–4).
  - Схемы и 3-составные имена таблиц: покрыто (тесты 5–8).
  - Ошибки в имени таблицы (пустота, `\0`): покрыто (тесты 9–11).
  - Валидация колонок (пустой массив, allowlist, дубликаты, регистрозависимость): покрыто (тесты 12–17).
  - Клауза WHERE: покрыто (тесты 18–23).
  - Клауза ORDER BY: покрыто (тесты 24–29).
  - Клауза LIMIT/OFFSET: покрыто (тесты 30–36). **Обнаружен вакуум покрытия:** протестирован случай `limit` без `offset`, но отсутствует тест для `offset` без `limit`.
  - Комбинированная сборка и SQL-инъекции: покрыто (тесты 37–41).
  - Обработка ошибок, Result-паттерн, отсутствие throw, иммутабельность входных данных: покрыто (тесты 42–45).

---

## 6. Итоговая таблица находок

| ID | Область | Описание | Файл:строка | Severity | Уверенность |
|---|---|---|---|---|---|
| **DB-1** | Runtime / Types | Небезопасный каст `spec.limit as number` приводит к ошибке `invalid_limit` при передаче `offset` без `limit` | `packages/db/src/select-query.ts:80` | Medium | Подтверждено |
| **DB-2** | API Consistency | Несогласованность имени `field` в ошибках (`identifier`/`where`/`sort` вместо `table`/`whereEquals`/`orderBy`) | `packages/db/src/select-query.ts:28, 61, 70` | Low | Подтверждено |
| **DB-3** | Robustness | Отсутствие валидации `allowedColumns` на пустоту/массив с кодом `empty_allowed` | `packages/db/src/select-query.ts:37` | Low | Подтверждено |
