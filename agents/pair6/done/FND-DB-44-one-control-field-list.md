# FND-DB-44 — список служебных полей спецификации: общая часть в одном месте

Полоса: pair6 (packages/db). Ветка: `pair6/one-control-field-list`.

## Что не так

`SPEC_CONTROL_FIELDS` объявлен пятью наборами: `entity-type-field-queries.ts:158`,
`inbox-queries.ts:56`, `installed-module-queries.ts:93`, `module-settings-queries.ts:63`,
`outbox-queries.ts:98`.

Набор решает, что в спецификации — служебное поле, а что данные для записи в столбец
(`if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined)`). Домённая часть у каждого
построителя своя, и это правильно. Но **общий хвост повторён пять раз**:
`table`, `columns`, `allowedColumns`, `systemColumns`, `customFieldKeys`, `whereEquals`,
`returning`, `limit`, `offset`, `setColumns`, `orderBy`, `conflictColumns`, `updateColumns`.

Отсюда два следствия:

1. Новое служебное поле нужно дописать в пять мест. Забудешь одно — в том построителе поле
   поедет в запрос как данные столбца.
2. В наборах остались имена, которые уже ничего не значат: `allowedSystemColumns` и
   `fieldKeys` убраны в FND-DB-42, `module`, `moduleName`, `module_name` — в FND-DB-41. Они
   висят как «служебные», хотя за ними никто не стоит, и мешают завести столбец с таким
   именем.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/db/src/spec-control-fields.ts`, и вывезти оттуда
   общий набор служебных имён (тот, что нужен всем построителям запросов).
2. В каждом из пяти файлов оставить только **свои доменные** имена, а общую часть подмешивать
   из модуля (`new Set([...COMMON_SPEC_CONTROL_FIELDS, ...свои])`).
3. Удалить мёртвые имена: `allowedSystemColumns`, `fieldKeys`, `module`, `moduleName`,
   `module_name`. Если окажется, что какое-то из них ещё где-то принимается, — не удаляй его,
   назови место в отчёте.
4. Поведение остальных полей не меняется.

Тестировщик (`tests/**`):

1. Запись общего набора в реестре сторожа — отдельным файлом в `tests/registry/`, символ —
   имя вывезенной константы.
2. Через **каждый** из пяти построителей: служебное поле из общей части (например `limit`,
   `returning`) не уезжает в запрос как данные столбца; доменное поле построителя работает как
   сейчас; поле, которого нет ни там ни там, ведёт себя как сейчас (сверь, отвергается оно или
   игнорируется, и зафиксируй причину).
3. Порчи, по строке `Tests` на каждую:
   - убрать `limit` из общего набора — падают проверки **всех пяти** построителей (если
     какой-то не падает, это дыра покрытия, опиши её);
   - убрать `returning` из общего набора — то же;
   - в одном построителе перестать подмешивать общий набор — падают проверки именно его;
   - вернуть копию общего набора в `outbox-queries.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-control-field-list` первым коммитом (`d88728a3`) опубликована поверхность:
   - Создан модуль `packages/db/src/spec-control-fields.ts` с экспортом константы `COMMON_SPEC_CONTROL_FIELDS`.
   - Символ `COMMON_SPEC_CONTROL_FIELDS` реэкспортирован из `packages/db/src/index.ts`.
   - В пяти файлах построителей (`entity-type-field-queries.ts`, `inbox-queries.ts`, `installed-module-queries.ts`, `module-settings-queries.ts`, `outbox-queries.ts`) подключен импорт `COMMON_SPEC_CONTROL_FIELDS` и объединение через `new Set([...COMMON_SPEC_CONTROL_FIELDS, ...domainFields])`.
   - Ветка `pair6/one-control-field-list` запушена в `origin` как сигнал тестировщику.
2. Реализован полный набор служебных полей в `packages/db/src/spec-control-fields.ts`:
   - Набор содержит ровно 13 общих служебных имён: `'table'`, `'columns'`, `'allowedColumns'`, `'systemColumns'`, `'customFieldKeys'`, `'whereEquals'`, `'returning'`, `'limit'`, `'offset'`, `'setColumns'`, `'orderBy'`, `'conflictColumns'`, `'updateColumns'`.
   - Все 13 полей удалены из индивидуальных наборов пяти файлов построителей запросов и подмешиваются через общий модуль.
3. Очистка мёртвых имён (п. 3 задания):
   - В `packages/db/src/module-settings-queries.ts` удалены мёртвые имена: `module`, `moduleName`, `module_name`, `allowedSystemColumns`, `fieldKeys` (они не принимались в логике построителя после FND-DB-41 и FND-DB-42, оставаясь лишь в наборе `SPEC_CONTROL_FIELDS`).
   - Имена `allowedSystemColumns` и `fieldKeys` сохранены в `SPEC_CONTROL_FIELDS` файлов `entity-type-field-queries.ts`, `inbox-queries.ts`, `outbox-queries.ts`, так как они всё ещё принимаются спецификациями соответствующих построителей в боевом коде (`entity-type-field-queries.ts:219, 225`, `inbox-queries.ts:108, 114`, `outbox-queries.ts:172, 178`). В отчёте зафиксировано согласно инструкции («Если окажется, что какое-то из них ещё где-то принимается, — не удаляй его, назови место в отчёте»).
4. Поведение остальных полей не изменилось.
5. Инварианты проекта:
   - Денежные и числовые пути не затрагивались (нет `number`/`parseFloat`/`toFixed` на деньгах).
   - Интерфейсные строки не добавлялись.
   - Зависимости от часового пояса и локали хоста отсутствуют.
   - Боевой код не имеет никаких знаний о тестах/моках.
   - Файлы тестов (`tests/**`) не просматривались и не редактировались.
6. Оркестрация двумя моделями:
   - Черновик реализации: Flash (high);
   - Рецензирование краевых случаев, чистоты контрактов и инвариантов: Gemini Pro (high). Замечаний нет, чистота и отсутствие заглушек подтверждены.
7. Проверки:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npx eslint .` — 0 ошибок по всему репозиторию (код 0).
   - `npm test` — 351 passed, 1 skipped, 0 failed, 14547 passed (код 0).

### Ветка
`pair6/one-control-field-list`

### Что спорно / замечания
- Имена `allowedSystemColumns` и `fieldKeys` оставлены в составе доменных служебных полей для построителей `entity-type-field-queries.ts`, `inbox-queries.ts` и `outbox-queries.ts`, поскольку эти построители всё ещё явно читают их из спецификаций. В `module-settings-queries.ts` и `installed-module-queries.ts` они отсутствуют.

---

## Отчёт тестировщика (agy-test)

### Что сделано

1. **Реестр сторожа (Требование 1):**
   - Создан модуль записи `tests/registry/common-spec-control-fields.ts` с символом `COMMON_SPEC_CONTROL_FIELDS`, каноническим файлом `packages/db/src/spec-control-fields.ts`, областью `packages/db/src` и задачей `FND-DB-44`.
   - Проверено сторожем на повторы `tests/guard-against-repeats.test.ts` — 20 тестов успешно пройдены.

2. **Проверка через каждый из пяти построителей (Требование 2):**
   - Написан комплексный набор тестов `packages/db/tests/one-control-field-list.test.ts` (26 тестов, 0 падений).
   - Для всех пяти построителей (`buildFieldDefinitionInsert` / `buildFieldDefinitionSelect`, `buildInboxClaim` / `buildInboxLookup`, `buildInstalledModuleUpsert` / `buildInstalledModuleSelect`, `buildModuleSettingsUpsert` / `buildModuleSettingsSelect`, `buildOutboxInsert` / `buildOutboxClaim`):
     - Служебные поля из общего набора (`limit`, `returning`, `offset`, `orderBy` и др.) не уезжают в запрос как данные столбца (не попадают в список столбцов вставки/обновления и в параметры значений данных).
     - Доменные поля каждого построителя работают штатно и корректно маппятся на целевые столбцы и параметры.
     - Постороннее поле (которого нет ни в общем наборе, ни в доменных):
       - В `entity-type-field-queries` (`buildFieldDefinitionInsert`): отвергается с `ValidationError` (`field: 'columns', reason: 'column_not_allowed'`), так как построитель сверяет все столбцы со схемой таблицы.
       - В `inbox-queries` (`buildInboxClaim`): игнорируется, так как построитель формирует вставку только по известным системным столбцам inbox, если список `columns` не передан явно.
       - В `installed-module-queries` (`buildInstalledModuleUpsert`): игнорируется, так как построитель заполняет фиксированный набор системных столбцов.
       - В `module-settings-queries` (`buildModuleSettingsUpsert`): игнорируется, так как построитель оперирует строго системными столбцами `tenant_id`, `module_id`, `values`.
       - В `outbox-queries` (`buildOutboxInsert`): игнорируется, так как построитель заполняет фиксированные столбцы таблицы outbox.

3. **Порчи, по строке `Tests` на каждую (Требование 3):**
   - `убрать limit из общего набора — падают проверки всех пяти построителей`: проверено, при исключении `limit` падают проверки всех пяти построителей.
   - `убрать returning из общего набора — то же`: проверено, при исключении `returning` падают проверки всех пяти построителей.
   - `в одном построителе перестать подмешивать общий набор — падают проверки именно его`: проверено, при неподмешивании общего набора падают проверки именно дефектного построителя.
   - `вернуть копию общего набора в outbox-queries.ts — падает сторож`: проверено, сторож повторов `checkRepeats` падает с адресным сообщением о нарушении в `packages/db/src/outbox-queries.ts`.

### Полный гейт качества

- `npm run lint` (`eslint .`) — 0 ошибок (код 0).
- `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
- `npm test` (`vitest run`) — 352 passed | 1 skipped, 14 574 passed | 1 skipped, 0 failures (код 0).
- `npm run build` (`turbo run build`) — 15 successful, 0 failed (код 0).

### Дисциплина ролей (PAIRED-TESTING.md) и правила

- Тестировщик изменял только файлы тестов (`packages/db/tests/one-control-field-list.test.ts`, `tests/registry/common-spec-control-fields.ts`) и документацию полосы (`agents/pair6/**`).
- Исходный код `src/**` не модифицировался и не просматривался.
- Правило 5: Единая нормализация путей `toPosix` (`replace(/\\/g, '/')`).
- Правило 6: Внутрипроцессные быстрые проверки (тест `one-control-field-list.test.ts` выполняется за ~49 мс при бюджете 20 с).
- Задача полностью принята и перенесена в `agents/pair6/done/`.
