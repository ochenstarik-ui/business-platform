# Пост-мерж аудит: cafe2239 (agy-analitiks)

- **Диапазон аудита:** `c905dab3d0cbc3943effb839876d8d25483435d7..cafe2239367de4a26dffe553d29a8fd401f13894`
- **Короткий SHA:** `cafe2239`
- **Merge commits в диапазоне:**
  - `c254685` (#241) Merge pull request 'feat(contracts): buildEntityIndex (FND-CONTRACT-4)' from pair6/entity-index into main
  - `4bbac26` (#242) Merge pull request 'chore(agents): вернуть в строй pair-1 и pair-5' from dispatch/revive-1-5 into main
  - `cafe223` (#239) Merge pull request 'feat(db): buildDeleteQuery (FND-DB-3)' from pair2/delete-query into main
- **Затронутые файлы с кодом и тестами:**
  - `packages/contracts/src/entity-index.ts`
  - `packages/contracts/src/index.ts`
  - `packages/contracts/tests/entity-index.test.ts`
  - `packages/db/src/delete-query.ts`
  - `packages/db/src/index.ts`
  - `packages/db/tests/delete-query.test.ts`
  - `VALIDATION-REPORT.md`
  - `agents/pair6/done/FND-CONTRACT-4-entity-index.md`
  - `agents/pair2/done/FND-DB-3-delete-query.md`
  - `agents/pair1/coder-inbox/FND-CORE-2-format-field-value.md`
  - `agents/pair5/coder-inbox/WORKER-2-load-worker-config.md`
- **Аналитик:** `agy-analitiks` (независимая панель)
- **Дата:** 2026-09-14

---

## 1. Резюме

В аудитный диапазон `c905dab3..cafe2239` вошли два ключевых инкремента фундамента платформы:
1. **FND-CONTRACT-4 (`packages/contracts`):** Функция `buildEntityIndex` — детерминированный построитель индекса сущностей по манифестам модулей платформы. Отображает сущности на модули-владельцы (`EntityOwner`), формирует составные идентификаторы `qualified` (`<shortName>.<Entity>`) и отслеживает флаг кастомизируемости сущностей (`configurable`).
2. **FND-DB-3 (`packages/db`):** Функция `buildDeleteQuery` — генератор безопасных параметризованных SQL-запросов на удаление (`DELETE FROM <table> WHERE ... [RETURNING ...]`), завершающий набор базовых CRUD-операторов Entity Engine на уровне БД.
3. **Chore #242:** Диспетчеризация задач для активированных пар исполнителей (`pair-1`, `pair-5`), затронувшая только файлы в `agents/*/coder-inbox/`.

### Ключевые результаты аудита:
1. **Соответствие спецификациям и контрактам:** Реализации обеих функций строго следуют требованиям спецификаций (FND-CONTRACT-4 и FND-DB-3). Все интерфейсы экспортированы в корневых точках входа пакетов (`packages/contracts/src/index.ts`, `packages/db/src/index.ts`).
2. **Безопасность БД и защита от потери данных:** В `buildDeleteQuery` полностью исключена возможность генерации нефильтрованного запроса `DELETE` без условий: при пустом или отсутствующем `whereEquals` возвращается `err({ field: 'whereEquals', reason: 'empty_where' })`. Значения данных никогда не конкатенируются в SQL — используются только позиционные плейсхолдеры `$1, $2, ...`.
3. **Защита от SQL-инъекций и Allowlist:** Имена таблиц проверяются через `quoteQualifiedIdentifier`, имена колонок фильтруются по белому списку `allowedColumns` и экранируются через `quoteIdentifier`. Любые дубликаты колонок в WHERE или RETURNING пресекаются.
4. **Отсутствие отражения ввода (No Reflected Input):** Все ошибки возвращаются в виде `ValidationError` со статическими литералами `field` и `reason`. Сырые данные и неразрешенные идентификаторы не интерполируются в текст ошибок.
5. **Иммутабельность и Prototype Safety:** Обе функции возвращают глубоко замороженные структуры (`Object.freeze`), не мутируют входные объекты и корректно обрабатывают объекты без прототипа (`Object.create(null)`). В `entity-index.ts` обращение к полям манифеста защищено через `hasOwn`.
6. **Независимость от окружения:** Сортировка в `buildEntityIndex` реализована через лексикографическое сравнение по кодовым единицам UTF-16 (`<` / `>`) без вызова `localeCompare`, что обеспечивает абсолютный детерминизм порядка независимо от локали и ОС сервера.
7. **Тестовое покрытие и валидация:** 74 новых теста (33 в `entity-index.test.ts` и 41 в `delete-query.test.ts`). Вакуумных тестов, проглоченных ошибок или `skip`/`fails` нет. Монорепозиторий полностью зеленый: 126 test files passed, 3484 passed, lint и typecheck чистые (0 ошибок).
8. **Дефектов уровня critical/high не обнаружено.** Сформированы три архитектурных наблюдения рекомендательного характера.

---

## 2. Деньги и количества (Money & Precision)

- **Статус:** Чисто.
- В измененных исходных файлах (`packages/contracts/src/entity-index.ts`, `packages/db/src/delete-query.ts`) операции с денежными суммами, балансами, ценами или валютами отсутствуют.
- Методы `Number`, `parseFloat`, `toFixed` и объект `Math` в коде не используются (проверено прямым анализом и статическим поиском).
- В `buildDeleteQuery` значения колонок не принимаются и не преобразуются; в тестах денежные поля (например, `total_minor`) фигурируют исключительно как символические имена колонок в allowlist.
- Требование спецификации («без `Number`/`parseFloat`/`toFixed`») полностью соблюдено.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Статус:** Чисто.
- **Секреты в диффе:** Отсутствуют. Никаких токенов, паролей или приватных конфигураций в репозиторий не добавлено (строка `SUPER_SECRET_INTERNAL_PAYLOAD_98765` в `delete-query.test.ts` применяется исключительно в негативном тесте на отсутствие утечки данных в объекте ошибки).
- **Изоляция арендаторов и безопасность SQL в `buildDeleteQuery`:**
  - **Защита от полного удаления таблицы (empty_where):**
    ```ts
    if (!rawWhereEquals || !Array.isArray(rawWhereEquals) || rawWhereEquals.length === 0) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'empty_where' }));
    }
    ```
    Запрос `DELETE` без предикатов не может быть сгенерирован ни при каких входных данных. Это предотвращает катастрофическое стирание таблиц при сбоях формирования фильтра арендатора (`tenant_id`).
  - **Защита от SQL-инъекций:**
    - Имена таблиц валидируются через `quoteQualifiedIdentifier(s.table)`: сегменты экранируются двойными кавычками, ограничиваются 63 байтами, проверяются на отсутствие null-байтов и разделяются точками (до 3 сегментов).
    - Колонки предиката WHERE и клаузы RETURNING обязаны входить в `allowedColumns`. Каждое имя экранируется через `quoteIdentifier`.
    - Значения фильтрации никогда не интерполируются в SQL — генерируются строгие плейсхолдеры `$1, $2, ...`, нумерация начинается строго с `$1`.
    - Дублирующиеся колонки отклоняются с ошибкой `duplicate_column`.
- **Отражение ввода (Reflected Input):**
  - В `buildEntityIndex`:
    - `{ field: 'manifests', reason: 'invalid_type' }`
    - `{ field: 'id', reason: 'invalid_id' }`
    - `{ field: 'id', reason: 'duplicate_module_id' }`
    - `{ field: 'entities', reason: 'invalid_type' }`
    - `{ field: 'entities', reason: 'invalid_entity' }`
    - `{ field: 'entities', reason: 'duplicate_entity' }`
    - `{ field: 'configurableEntities', reason: 'invalid_type' }`
    - `{ field: 'configurableEntities', reason: 'unknown_configurable_entity' }`
    - `{ field: 'configurableEntities', reason: 'duplicate_entity' }`
  - В `buildDeleteQuery`:
    - `{ field: 'spec', reason: 'invalid_type' }`
    - `{ field: 'whereEquals', reason: 'empty_where' }`
    - `{ field: 'whereEquals', reason: 'field_not_allowed' }`
    - `{ field: 'whereEquals', reason: 'duplicate_column' }`
    - `{ field: 'returning', reason: 'field_not_allowed' }`
    - `{ field: 'returning', reason: 'duplicate_column' }`
    - Ошибки от `quoteQualifiedIdentifier` и `buildWhereEquals` пробрасываются со статическими причинами (`invalid_type`, `empty_part`, `too_many_parts`, `invalid_char`, `too_long`).
  - Ни в одном сценарии пользовательские строки, переданные в качестве аргументов, не подставляются в текст сообщений об ошибках.
- **Иммутабельность и Prototype Safety:**
  - В `entity-index.ts` все обращения к свойствам манифеста (`id`, `entities`, `configurableEntities`) выполняются через хелпер `hasOwn(obj, prop)` (`Object.prototype.hasOwnProperty.call`), что исключает влияние прототипа.
  - В `delete-query.ts` входная спецификация `spec` не мутируется; безопасная работа с `Object.create(null)` подтверждена тестом.
  - Результирующие структуры обеих функций глубоко заморожены через `Object.freeze` (включая внутренние массивы и вложенные объекты).

---

## 4. Локали, таймзоны и окружение хоста

- **Статус:** Чисто.
- **Детерминизм сортировки:**
  - В `entity-index.ts` функция сортировки реализована через чистый операторный компаратор:
    ```ts
    function compareAsc(a: string, b: string): number {
      if (a < b) return -1;
      if (a > b) return 1;
      return 0;
    }
    ```
  - Сравнение производится по кодовым точкам UTF-16, без вызова `localeCompare` или `Intl.Collator`. Порядок элементов в `EntityIndex` идентичен на любых хостах и операционных системах независимо от системных настроек `LANG`, `LC_ALL` или таймзоны.
- **Зависимости от времени:**
  - В измененных файлах нет работы с системным временем (`Date`, `Intl`, таймзоны).
- **Интерфейсные строки:**
  - Изменения затрагивают сугубо внутренние контракты и слой генерации SQL-запросов; пользовательских строк UI, требующих добавления в словари локализации (`ru`/`en`), в данном инкременте нет.

---

## 5. Регрессии и вакуумные тесты

- **Статус:** Чисто.
- **Тестовое покрытие:**
  - `packages/contracts/tests/entity-index.test.ts`: 33 теста, покрывающих валидацию аргументов, reverse-DNS формат идентификаторов, регулярное выражение имен сущностей (`^[A-Z][A-Za-z0-9]*$`), уникальность идентификаторов, обработку `configurableEntities`, детерминированную сортировку и защиту от мутаций.
  - `packages/db/tests/delete-query.test.ts`: 41 тест, покрывающий валидацию спецификации, проверку квалифицированных имен таблиц, запрет `empty_where`, проверку белого списка полей, проверку дубликатов, генерацию SQL с RETURNING и без, точное соответствие длины и порядка `parameterOrder` числу плейсхолдеров, экранирование кавычек и Unicode, а также проверку безопасности против SQL-инъекций.
- **Вакуумные проверки:**
  - В новых тестах отсутствуют конструкции `skip`, `fails`, `todo` или пустые тестовые блоки.
  - Нет подавленных ошибок или пустых блоков `catch {}`.
- **Состояние всего монорепозитория:**
  - Тесты: 126 test files passed, 1 skipped (`orders-isolation.test.ts` — известный внешний интеграционный тест, не связанный с диффом), 3484 passed тестов, 0 failed.
  - Линтер (`npm run lint`): 0 ошибок, 0 предупреждений.
  - Проверка типов (`npm run typecheck`): 0 ошибок во всех рабочих пространствах.

---

## 6. Находки и архитектурные наблюдения (Advisory Notes)

Дефектов с уровнем severity `CRITICAL` или `HIGH` в проаудированном диапазоне не выявлено. Ниже приведены наблюдения архитектурного характера:

### Наблюдение 1: Разрешение потенциальных коллизий коротких имен модулей в `buildEntityIndex`
- **Файл:строка:** [packages/contracts/src/entity-index.ts:121-126](file:///srv/projects/wt-analyst-agy-analitiks/packages/contracts/src/entity-index.ts#L121-L126)
- **Суть:** Короткое имя блока формируется как последний сегмент reverse-DNS (`id.slice(id.lastIndexOf('.') + 1)`). Если в системе появятся два разных модуля с одинаковым последним сегментом (например, `ru.krona.sales.orders` и `ru.krona.warehouse.orders`), оба получат короткое имя `orders`. При наличии в обоих модулях сущности `Item` в результирующий индекс попадут две записи с одинаковым `qualified: 'orders.Item'`.
- **Сценарий:**
  - Вход: модули `ru.krona.sales.orders` и `ru.krona.warehouse.orders`, оба объявляют сущность `Item`.
  - Результат: индекс возвращает две записи с `qualified: 'orders.Item'`. Сортировка детерминирована благодаря вторичному ключу `moduleId` (строка 143), однако вызывающий код, индексирующий сущности по `qualified`, может перезаписать одну другой.
- **Уверенность:** Подтверждено (поведение кода).
- **Severity:** `LOW / ADVISORY`. В рамках соглашений Krona модули имеют уникальные имена блоков (`crm`, `billing`, `staff`), но при расширении платформы рекомендуется добавить валидацию уникальности коротких имен или использовать составной префикс при наличии конфликтов.

### Наблюдение 2: Формат ошибки при пустом массиве `returning: []` в `buildDeleteQuery`
- **Файл:строка:** [packages/db/src/delete-query.ts:70-72](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/delete-query.ts#L70-L72)
- **Суть:** При передаче `returning: []` функция возвращает `err({ field: 'returning', reason: 'field_not_allowed' })`.
- **Сценарий:** Разработчик передает явный пустой массив `returning: []`, ожидая причину `empty_returning` или `empty_columns`, аналогично `whereEquals` -> `empty_where`.
- **Уверенность:** Подтверждено.
- **Severity:** `INFO`. Поведение полностью соответствует спецификации FND-DB-3 («непустой, каждая колонка из allowedColumns (иначе field_not_allowed)») и проверено соответствующим тестом, однако семантически причина `empty_returning` была бы более выразительной.

### Наблюдение 3: Детерминизм `parameterOrder` в `buildDeleteQuery`
- **Файл:строка:** [packages/db/src/delete-query.ts:134](file:///srv/projects/wt-analyst-agy-analitiks/packages/db/src/delete-query.ts#L134)
- **Суть:** Порядок параметров в `parameterOrder` строго соответствует порядку перечисления полей в массиве `whereEquals`. Длина массива строго совпадает с количеством плейсхолдеров в сгенерированном SQL.
- **Уверенность:** Подтверждено.
- **Severity:** `POSITIVE FINDING`. Отдельный тест гарантирует, что колонки из `returning` не попадают в `parameterOrder`, обеспечивая корректное связывание параметров в драйвере БД.

---

## 7. Заключение

Инкремент `c905dab3..cafe2239` выполнен качественно и аккуратно:
- Пакет `packages/contracts` получил надежный инструмент сборки индекса сущностей `buildEntityIndex` с гарантией детерминизма и prototype safety.
- Пакет `packages/db` завершил CRUD-слой безопасной функцией `buildDeleteQuery`, исключающей нефильтрованное удаление данных и инъекции.
- Полный набор проверок монорепозитория (тесты, линтер, typecheck) пройден без единой ошибки.
- Код готов к дальнейшей эксплуатации и передаче ревьюеру.
