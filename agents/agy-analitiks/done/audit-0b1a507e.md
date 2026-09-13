# Пост-мерж аудит: коммит `0b1a507e`

- **Аналитик:** `agy-analitiks`
- **Диапазон аудита:** `93b59dddb2fdfd9e835097e6a66e8d76a7685267` .. `0b1a507e5a3138c28a2b4b40f69d8050a405d8a2`
- **Базовый коммит ($KRONA_AUDIT_FROM):** `93b59dddb2fdfd9e835097e6a66e8d76a7685267`
- **Целевой коммит ($KRONA_AUDIT_TO):** `0b1a507e5a3138c28a2b4b40f69d8050a405d8a2`
- **Дата проверки:** 2026-09-13
- **Статус:** Принято с 1 минорным замечанием к качеству тестов безопасности (TST-1, Low — вакуумный ассерт на SQL-инъекцию)

---

## 1. Состав изменений в диапазоне

В проверяемый диапазон вошёл один пулл-реквест:
- **PR #235 (`feat(db): buildInsertQuery / buildUpdateQuery (FND-DB-2)`):**
  - [`packages/db/src/write-query.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/write-query.ts): реализация функций `buildInsertQuery(spec)` и `buildUpdateQuery(spec)`, а также интерфейсов `InsertQuerySpec`, `UpdateQuerySpec`, `BuiltQuery`.
  - [`packages/db/src/index.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/index.ts): реэкспорт новых функций и типов из `./write-query.js`.
  - [`packages/db/tests/write-query.test.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/tests/write-query.test.ts): модульные тесты для `buildInsertQuery` и `buildUpdateQuery` (28 тестов по требованиям спецификации).
  - [`agents/pair2/done/FND-DB-2-write-queries.md`](file:///srv/projects/wt-analyst-agy-analitiks/agents/pair2/done/FND-DB-2-write-queries.md): перенос задачи из `coder-inbox` в `done` с отчётом исполнителя.

---

## 2. Деньги и количества (BigInt / Minor Units)

- **Статус:** **Чисто.**
- **Анализ:**
  - В файле [`packages/db/src/write-query.ts`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/write-query.ts) полностью отсутствуют примитивы и функции работы с числами с плавающей точкой: нет `number`, `parseFloat`, `toFixed`, `parseInt`, `Math`.
  - Функции `buildInsertQuery` и `buildUpdateQuery` оперируют исключительно метаданными схемы (именами таблиц, колонок, списком разрешённых полей) и генерируют нумерованные позиционные плейсхолдеры (`$1`, `$2`, …). Значения данных (включая денежные суммы в минорных единицах и количества) не обрабатываются генератором запросов и остаются у вызывающего кода для передачи драйверу БД через массив параметров.

---

## 3. Изоляция арендаторов, RLS, отражение ввода, SQL, секреты

- **Изоляция арендаторов / RLS:** **Чисто.**
  - Реализован строгий запрет на выполнение операций `UPDATE` без предиката: при пустом или отсутствующем массиве `whereEquals` возвращается ошибка `err(field: 'whereEquals', reason: 'empty_where')` ([`packages/db/src/write-query.ts:180-182`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/write-query.ts#L180-L182)). Это предотвращает случайное повреждение данных между тенантами при неполной спецификации условий обновления.
  - Порядок параметров (`parameterOrder`) строго детерминирован и разделяет обновляемые колонки (`SET`) и колонки условий (`WHERE`), гарантируя корректное биндинг-сопоставление значений (включая идентификаторы тенанта, например `tenant_id`).
- **Защита от SQL-инъекций:** **Чисто.**
  - Значения пользовательских данных ни при каких обстоятельствах не конкатенируются в тело SQL-запроса.
  - Имя таблицы валидируется и экранируется через `quoteQualifiedIdentifier(table)` (поддержка `schema.table`, ограничение до 3 частей, валидация длины до 63 байт, экранирование внутренних кавычек `""`, запрет управляющих символов и нулевых байтов).
  - Имена колонок для вставки (`columns`), обновления (`SET`), фильтрации (`whereEquals`) и возврата (`returning`) строго валидируются по белому списку `allowedColumns` через `Set<string>.has()` и экранируются через `quoteIdentifier()`.
- **Отражение непроверенного ввода (Reflected Input / XSS):** **Чисто.**
  - Все ошибки возвращаются в виде структурированного `ValidationError` с константными строковыми кодами (`empty_columns`, `field_not_allowed`, `duplicate_column`, `empty_where`, `invalid_type`).
  - Недопустимые имена полей, переданные пользователем, не попадают в текст ошибок (`message` или `details`), что исключает утечку схемы или reflected-инъекции.
- **Безопасность прототипов (Prototype Pollution & Immutability):** **Чисто.**
  - Входные параметры не мутируются. Код безопасно обрабатывает объекты без прототипа (`Object.create(null)`), не вызывая методы `Object.prototype`.
  - Результирующий объект `BuiltQuery` и его поле `parameterOrder` защищены через `Object.freeze`.
- **Секреты в диффе:** **Чисто.**
  - В диффе отсутствуют реальные пароли, API-ключи или токены доступа.

---

## 4. Локали и независимость от окружения

- **Локализация (ru/en):** **Чисто.**
  - Пакет `@krona/db` является низкоуровневой системной библиотекой генерации SQL и не содержит пользовательских строковых констант интерфейса. Ошибки типизированы машинными кодами `DomainErrorDetails`.
- **Зависимость от часового пояса и локали хоста:** **Чисто.**
  - В коде отсутствуют вызовы `Date`, `Intl` или зависящие от локали методы строк вроде `localeCompare`.

---

## 5. Регрессии и тесты (Test Quality & Regressions)

- **Общее состояние тестов:**
  - Набор тестов `packages/db/tests/write-query.test.ts` содержит 28 тестов, охватывающих основные сценарии `buildInsertQuery` и `buildUpdateQuery`.
  - Все 122 тестовых файла кодовой базы (3239 тестов) успешно проходят (`npm test`).
  - Статический анализ (`npm run lint`), проверка типов (`npm run typecheck`) и сборка всех 15 пакетов монорепозитория (`npm run build`) завершаются без ошибок.
  - Конструкции `skip`, `todo`, `only`, `it.fails` в добавленных тестах отсутствуют.

---

### Замечание TST-1: Фиктивный (вакуумный) ассерт в тесте безопасности на SQL-инъекцию

1. **Суть:**
   В тесте безопасности `'never places raw values or injection payloads into generated SQL string'` объявлена локальная переменная с пейлоадом SQL-инъекции:
   ```ts
   const injectionAttempt = "'; DROP TABLE users; --";
   ```
   Однако эта переменная **вообще не передаётся** в тестируемую функцию `buildInsertQuery(spec)`. Входной объект `spec` содержит стандартные безопасные литералы `{ table: 'users', columns: ['name'], allowedColumns: ['name'] }`.
   После выполнения функции тест проверяет:
   ```ts
   expect(res.value.sql).not.toContain(injectionAttempt);
   expect(res.value.sql).not.toContain('DROP TABLE');
   ```
   Поскольку `injectionAttempt` никак не связан со входом функции, данная проверка является фиктивной: она тестирует лишь то, что `buildInsertQuery` на чистом входе не генерирует произвольную подстроку `'DROP TABLE'`.
2. **Файл:строка:**
   [`packages/db/tests/write-query.test.ts:812-827`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/tests/write-query.test.ts#L812-L827)
3. **Сценарий отказа / Риск:**
   В спецификации `FND-DB-2` (§ «ГЛАВНОЕ ТРЕБОВАНИЕ БЕЗОПАСНОСТИ») требовалось:
   *«Отдельный тест: ни одно «опасное» значение (`'; DROP TABLE x; --`) не встречается в полученной строке запроса.»*
   В текущей реализации теста пейлоад остаётся неиспользованным. Если бы функция, например, читала посторонние поля из `spec` (такие как `spec.rawSql` или `spec.values`) или не экранировала пейлоады в нетипизированных входах, текущий тест всё равно оставался бы зелёным.
4. **Уверенность:** подтверждено.
5. **Severity:** Low (Test Quality / Vacuum Assertion).
6. **Рекомендация:**
   Сделать проверку предметной, протестировав попытку инъекции через дополнительные нетипизированные свойства или через разрешённые имена с кавычками/разделителями команд:
   ```ts
   it('never places raw values or injection payloads from extra properties or identifiers', () => {
     const injectionAttempt = "'; DROP TABLE users; --";
     const untypedSpec = {
       table: 'users',
       columns: ['name'],
       allowedColumns: ['name'],
       values: [injectionAttempt],
       raw: injectionAttempt,
     };
     const res = untypedInsert(untypedSpec);
     expect(isOk(res)).toBe(true);
     if (isOk(res)) {
       expect(res.value.sql).toBe('INSERT INTO "users" ("name") VALUES ($1)');
       expect(res.value.sql).not.toContain(injectionAttempt);
     }
   });
   ```

---

## 6. Сводная таблица находок

| ID | Категория | Файл:строка | Описание | Уверенность | Severity |
|---|---|---|---|---|---|
| **TST-1** | Тесты / Качество верификации | [`packages/db/tests/write-query.test.ts:812-827`](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/tests/write-query.test.ts#L812-L827) | Вакуумный ассерт: переменная `injectionAttempt` объявлена, но не передана во входные данные `buildInsertQuery` | подтверждено | Low |

---

## 7. Вердикт

Код изменений в коммите `0b1a507e` (`FND-DB-2`):
- Полностью соответствует архитектурным требованиям фундамента по безопасности динамического SQL, изоляции идентификаторов и параметризации значений.
- Не содержит нарушений по денежному тракту (`bigint`/минорные единицы), локалям или утечкам секретов.
- Замечание TST-1 носит характер улучшения тест-сьюта и не блокирует эксплуатацию кодовой базы.
