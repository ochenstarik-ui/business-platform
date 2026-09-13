# Пост-мерж аудит: 5ae3020c (agy-analitiks)

- **Диапазон аудита:** `0f072d62e4054640354cdae80d8d75141388b9f1..5ae3020cdeccee0df176868b9481d9676f707697`
- **Короткий SHA:** `5ae3020c`
- **Merge commits в диапазоне:**
  - `089e5e6` (#199) Merge pull request 'feat(db): buildWhereEquals (DB-8)' from pair4/where-equals into main
  - `5ae3020` (#200) Merge pull request 'chore(agents): развернуть пары+grok+codex на фундамент (Entity Engine/loader/settings)' from dispatch/foundation-round1 into main
- **Затронутые файлы с кодом и контрактами:**
  - `packages/db/src/where-equals.ts` (новый модуль: генерация safe WHERE clause)
  - `packages/db/src/index.ts` (экспорт `buildWhereEquals`)
  - `packages/db/tests/where-equals.test.ts` (тесты: 54 тест-кейса по DB-8)
- **Затронутые файлы заданий и отчётов:**
  - `agents/pair4/done/DB-8-build-where-equals.md` (принятый отчёт)
  - `agents/pair4/coder-inbox/FND-DB-1-build-select-query.md` (новое задание pair4)
  - `agents/pair/coder-inbox/FND-CORE-1-coerce-field-value.md` (новое задание pair1)
  - `agents/pair2/coder-inbox/FND-CFG-1-normalize-settings-schema.md` (новое задание pair2)
  - `agents/pair3/coder-inbox/FND-API-1-match-module-route.md` (новое задание pair3)
  - `agents/grok/inbox/FND-CONTRACT-1-resolve-load-order.md` (новое задание grok)
  - `agents/codex/inbox/FE-SHELL-1-platform-generated-settings.md` (новое задание codex)
  - `VALIDATION-REPORT.md` (обновление метрик документации)
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-12

---

## 1. Резюме

В данном диапазоне слияний влиты:
1. **Реализация `buildWhereEquals` в `@krona/db` (PR #199 / DB-8):** чистая функция безопасной генерации клаузы SQL `WHERE "col1" = $1 AND "col2" = $2` с валидацией по allowlist, квотированием идентификаторов через `quoteIdentifier`, настраиваемым смещением позиционных параметров `startIndex` и контролем дубликатов.
2. **Набор тестов `where-equals.test.ts`:** 54 теста, охватывающих 10 функциональных требований спецификации DB-8.
3. **Раздача задач первого раунда фундамента (PR #200):** подготовка заданий для исполнителей (пары 1–4, grok, codex) по архитектуре Entity Engine, Module Loader и Configuration Engine.

### Итог проверки
Код реализован качественно, строго соответствует спецификации DB-8 и архитектурным соглашениям `@krona/db`. Все 54 теста проходят успешно. Блокирующих уязвимостей, утечек секретов или нарушений денежного контракта не обнаружено. Выявлены две минорные особенности контракта (уровень Low / Info) для учета в последующих слоях фундамента.

---

## 2. Деньги и количества (Money & Precision)

- **Проверка измененного кода:** В коде `packages/db/src/where-equals.ts` и `packages/db/src/index.ts` операции с деньгами отсутствуют. Функция оперирует исключительно метаданными схемы БД (именами колонок) и индексами позиционных параметров SQL (`$1`, `$2`, ...).
- **Счетчики и смещения:** Индекс `startIndex` валидируется через `Number.isSafeInteger(start) && start >= 1`.
- **Защита от переполнения:** Суммирование диапазона плейсхолдеров выполнено в `BigInt`:
  ```ts
  if (BigInt(start) + BigInt(columns.length) - 1n > MAX_SAFE_INTEGER_BIGINT) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }
  ```
  Это исключает выход за пределы safe integer и потерю точности IEEE-754 при генерации номеров параметров `$n`.
- **Контроль новых задач в inbox:**
  - В `FND-CORE-1-coerce-field-value.md` требование 6 явно предписывает: `money` только в минорных единицах целым (`^[+-]?\d+$` -> `bigint`), без float-парсинга (`Number()` / `parseFloat` / `toFixed`).
  - В `FE-SHELL-1-platform-generated-settings.md` требование 2 фиксирует отображение поля `money` «в минорных единицах, без float-форматирования на клиенте».

**Результат:** Проверено, чисто.

---

## 3. Изоляция арендаторов / RLS, отражение ввода, SQL-инъекции, секреты

### 3.1. SQL-инъекции
- Имена колонок валидируются по строгой проверке принадлежности множеству `allowedSet.has(col)`.
- Каждое имя колонки квотируется через принятый `quoteIdentifier(col)`. Проверяется длина (до 63 байт UTF-8), отсутствие управляющих символов (`\0`..`\x1f`) и экранирование двойных кавычек удвоением (`"` -> `""`).
- Значения параметров не конкатенируются в SQL-строку, а связываются строго через позиционные плейсхолдеры `$n`.
- Любые попытки передачи инъекций в именах колонок (например, `id; DROP TABLE users` или `col" OR "1"="1`) либо отклоняются `allowedSet.has(col)`, либо экранируются в валидный экранированный идентификатор PostgreSQL (`"id; DROP TABLE users"`), предотвращая выход за пределы синтаксического контекста идентификатора.

### 3.2. Отражение непроверенного ввода (Reflected Input)
- Проверены все возвращаемые экземпляры `ValidationError`:
  - `field: 'where', reason: 'empty_allowed'`
  - `field: 'startIndex', reason: 'invalid_start'`
  - `field: 'where', reason: 'field_not_allowed'`
  - `field: 'where', reason: 'duplicate_column'`
  - Ошибки из `quoteIdentifier`: `field: 'identifier', reason: 'invalid_type' | 'empty' | 'invalid_char' | 'too_long'`
- Ни одна ошибка не отражает пользовательский ввод (`col`, `columns`, `startIndex`) в полях `field`, `reason` или `message`. Риск утечки данных через сообщения валидации отсутствует.

### 3.3. Изоляция арендаторов (Tenant Isolation)
- `buildWhereEquals` сам по себе является универсальным низкоуровневым строителем предиката равенства. Он корректно строит условия вида `"tenant_id" = $1 AND "id" = $2`.
- При вызове с пустым списком колонок `columns = []` (или `undefined`/`null`) возвращается `ok('')`. Для верхнеуровневого потребителя (`buildSelectQuery` / `FND-DB-1`) это означает отсутствие условий фильтрации. Вызывающий код Entity Engine должен контролировать обязательное включение фильтра `tenant_id`, если запрос выполняется к мультиарендной таблице без принудительного RLS на уровне сессии БД.

### 3.4. Секреты в диффе
- Проверены все 12 файлов в диффе: пароли, токены доступа, приватные ключи и секреты отсутствуют.

**Результат:** Проверено, чисто.

---

## 4. Локали и часовые пояса

- Код `packages/db/src/where-equals.ts` — серверный платформенный модуль без пользовательского UI и локализуемых строк.
- Логика построения SQL не зависит от системного часового пояса, системной локали (`LC_ALL`, `LANG`) или глобального окружения хоста.
- Константные ключевые слова SQL (`WHERE`, `AND`, `=`) и формат плейсхолдеров (`$n`) фиксированы.

**Результат:** Проверено, чисто.

---

## 5. Регрессии и вакуумные тесты

- В `packages/db/tests/where-equals.test.ts` реализовано 54 теста.
- **Анализ покрытия:**
  - Полный охват всех 10 требований DB-8 (одиночные колонки, множественные через AND, кастомный startIndex, пустые колонки, отклонение запрещенных колонок, дубликаты, ошибки квотирования, пустой allowed, невалидный startIndex, защита от инъекций и иммутабельность входных данных).
- **Проверка на вакуумные тесты:**
  - Отсутствуют `skip`, `only`, `todo`, `it.fails`.
  - Отсутствуют пустые блоки `catch` и подавление исключений.
  - Позитивные и негативные ветки проверяются явными assertion-хелперами (`assertOk`, `assertValidationError`), гарантирующими строгое совпадение типов, кодов ошибок `reason` и названий полей `field`.
  - Входные массивы проверяются на иммутабельность (`Object.freeze`).

**Результат:** Проверено, чисто.

---

## 6. Находки и замечания

### Находка 1: Возврат `field_not_allowed` при передаче не-массива в `columns`
- **Суть:** В функции `buildWhereEquals` при передаче в аргумент `columns` значения некорректного типа (например, объекта `{ id: 1 }`, числа `123` или строки) возвращается ошибка с `reason: 'field_not_allowed'`:
  ```ts
  if (!Array.isArray(columns)) {
    return err(new ValidationError({ field: 'where', reason: 'field_not_allowed' }));
  }
  ```
- **Файл:строка:** `packages/db/src/where-equals.ts:41-43`
- **Сценарий отказа:**
  Разработчик в untyped JavaScript или при вызове с динамически распарсенным JSON ошибочно передает объект условий вида `{ status: 'active' }` вместо массива имен колонок `['status']`. Функция возвращает `{ field: 'where', reason: 'field_not_allowed' }`, что семантически сообщает о недопустимом имени поля, а не о некорректном типе входного аргумента (`invalid_type` / `invalid_columns`).
- **Уверенность:** Подтверждено.
- **Severity:** Low (Robustness / Developer Experience). На безопасность не влияет, функция защищена от исключений и возвращает Result.

---

### Находка 2: Отсутствие проверки верхнего лимита параметров PostgreSQL (65535)
- **Суть:** `buildWhereEquals` проверяет границу переполнения индексов параметров относительно `Number.MAX_SAFE_INTEGER` (`9007199254740991`):
  ```ts
  if (BigInt(start) + BigInt(columns.length) - 1n > MAX_SAFE_INTEGER_BIGINT) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }
  ```
  Однако протокол PostgreSQL (wire protocol) аппаратно ограничивает количество параметров подготовленного выражения 16-битным целым (`UInt16` — максимум 65535 параметров).
- **Файл:строка:** `packages/db/src/where-equals.ts:45-47`
- **Сценарий отказа:**
  Если в `buildWhereEquals` передано `startIndex: 65530` и список из 10 колонок, билдер сформирует плейсхолдеры вплоть до `$65539`. На этапе отправки запроса в PostgreSQL драйвер `pg` / сервер БД вернет ошибку протокола (`prepared statement has more than 65535 arguments`).
- **Уверенность:** Подтверждено.
- **Severity:** Info. Поведение симметрично соседнему `buildSetClause` и полностью укладывается в контракт низкоуровневого хелпера (валидацию на уровне протокола осуществляет драйвер БД).

---

### Находка 3: Семантика `ok('')` при пустом `columns` требует явного контроля в `buildSelectQuery`
- **Суть:** При передаче пустого массива колонок `columns: []` (или `undefined`/`null`), `buildWhereEquals` возвращает `ok('')` (пустая строка без предиката `WHERE`). Это штатное поведение по контракту DB-8.
- **Файл:строка:** `packages/db/src/where-equals.ts:37-39`, а также `agents/pair4/coder-inbox/FND-DB-1-build-select-query.md:27,41`
- **Сценарий отказа:**
  При композиции запроса в `buildSelectQuery`:
  ```ts
  const whereResult = buildWhereEquals(spec.whereEquals, spec.allowedColumns, 1);
  ```
  Если вызывающий код ожидает обязательную фильтрацию по арендатору (`whereEquals: ['tenant_id']`), но передает пустой массив или `undefined`, формируется запрос `SELECT ... FROM table` без клаузы WHERE. Если таблица не защищена RLS на уровне базы данных, такой запрос вернет данные всех арендаторов.
- **Уверенность:** Подтверждено.
- **Severity:** Info (Архитектурное напоминание для реализации `FND-DB-1`). В `buildSelectQuery` и Entity Engine необходимо гарантировать, что фильтрация по арендатору либо принудительно внедряется в `whereEquals`, либо обеспечивается RLS.

---

## 7. Заключение

Merge `089e5e6..5ae3020` полностью готов к интеграции. Реализация `buildWhereEquals` в `@krona/db` безопасна, надежна и готова к использованию строителем запросов `buildSelectQuery` (FND-DB-1).
