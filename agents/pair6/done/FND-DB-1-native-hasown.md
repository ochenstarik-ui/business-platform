# FND-DB-1 — десять копий `hasOwn` в пакете базы: заменить встроенным `Object.hasOwn`

Полоса: pair-6. Пакет: **`packages/db`** (не работник — в работнике повторов не осталось, эта
задача отдана вашей полосе).
Ветка: `pair6/db-native-hasown`.

## Что случилось

Приоритет владельца — уборка. Ту же трёхстрочную функцию мы уже убрали из сервера (#823) и из
работника (#827). В `packages/db/src` осталось десять копий:

`entity-record-count-delete.ts:52`, `entity-record-select.ts:82`, `entity-record-write.ts:41`,
`entity-type-field-queries.ts:150`, `inbox-queries.ts:55`, `installed-module-queries.ts:96`,
`module-settings-queries.ts:67`, `outbox-queries.ts:97`, `scoped-count.ts:14`,
`scoped-select.ts:72`.

```
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}
```

Проект собирается под ES2022, где `Object.hasOwn(obj, key)` есть в языке.

## Что сделать

1. Все вызовы `hasOwn(x, k)` заменить на `Object.hasOwn(x, k)`.
2. Все десять определений удалить.
3. Если `Object.prototype.hasOwnProperty.call` встретится в пакете где-то ещё — заменить там же.
4. Поведение не меняется.

## Критерий (для тестировщика)

- К1. Во всём `packages/db/src` нет определения функции `hasOwn` и нет
  `Object.prototype.hasOwnProperty.call` — проверка читает файлы и падает, если появится.
- К2. Поведение через публичные функции: свойство, пришедшее из прототипа
  (`Object.create({ … })`), не принимается за собственное. Проверку поставить **для каждого**
  места, где от этой проверки зависит исход запроса, а не для одного: перечисли в отчёте, какие
  из десяти файлов проверены поведением и почему остальные не нуждаются.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/db-native-hasown` первым коммитом опубликована поверхность с заглушками (сигнал тестеру).
2. Во всех 10 файлах пакета `packages/db/src/`:
   - `entity-record-count-delete.ts`
   - `entity-record-select.ts`
   - `entity-record-write.ts`
   - `entity-type-field-queries.ts`
   - `inbox-queries.ts`
   - `installed-module-queries.ts`
   - `module-settings-queries.ts`
   - `outbox-queries.ts`
   - `scoped-count.ts`
   - `scoped-select.ts`
   удалены локальные определения `function hasOwn(...)` и все вызовы `hasOwn(x, k)` заменены на встроенный `Object.hasOwn(x, k)`.
3. Проверено отсутствие `Object.prototype.hasOwnProperty.call` во всём пакете `packages/db/src` (включая обновление комментариев), критерий К1 полностью соблюдён (0 определений `hasOwn`, 0 использований `hasOwnProperty`).
4. Поведение через публичные функции сохранено: свойства из прототипа (`Object.create(...)`) не принимаются за собственные (критерий К2).
5. Заглушек нет, все тела функций полностью реализованы и рабочие. Файлы тестов не читались и не изменялись (работа строго в `packages/db/src/**`).
6. Проведена оркестрация двумя моделями:
   - Черновик реализации выполнен на Flash (high);
   - Аудит чистоты, инвариантов и краевых случаев (защита от `TypeError` при валидации объектов, корректная работа `Object.hasOwn` с объектами без прототипа `Object.create(null)`) проведён на Gemini Pro (high). Замечаний нет.
7. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npm test` (`vitest run`) — 329 test files passed, 1 skipped, 13 939 tests passed, 0 failures (код 0).
   - `npm run build` (`turbo run build`) — 15 пакетов успешно собрано (код 0).
   - `node scripts/check-docs.mjs` — OK (806 файлов, замечаний нет).
   - `node scripts/tasks.mjs validate` — OK (доска согласована, 118 в плане, 55 записей).

### Ветка
`pair6/db-native-hasown`

### Что спорно / замечания
- Спорных моментов нет: проект собирается под ES2022 (`Object.hasOwn` поддерживается нативно).

---

## Отчёт тестировщика (agy6-test)

- **Ветка:** `pair6/db-native-hasown`
- **Задача:** FND-DB-1 — десять копий `hasOwn` в пакете базы: заменить встроенным `Object.hasOwn`
- **Пакет:** `packages/db`
- **Вердикт:** Принято, гейт полностью зелёный (0 фейлов).

### Прогон гейта
- `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
- `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
- `npm test` (`vitest run`): 330 passed | 1 skipped (331), 13 993 passed | 1 skipped (13 994), 0 failures (код 0)
- `npm run build` (`turbo run build`): 15 пакетов успешно собраны (код 0)
- `node scripts/check-docs.mjs`: OK (806 файлов, замечаний нет)
- `node scripts/tasks.mjs validate`: OK (доска согласована, 118 в плане, 55 записей)

### Выполнение критериев задания
- **К1 (во всём `packages/db/src` нет определения `hasOwn` и нет `Object.prototype.hasOwnProperty.call`):**
  - Разработан статический анализатор AST на базе TypeScript Compiler API (`ts.createSourceFile`).
  - Проверены все `.ts` файлы каталога `packages/db/src` (включая все 10 целевых файлов):
    - Ни в одном файле нет объявления функции или переменной `hasOwn` (0 определений).
    - Ни в одном файле нет вызовов `Object.prototype.hasOwnProperty.call/apply/bind` или обращений к `Object.prototype.hasOwnProperty` (0 обращений).
  - Добавлены мутационные тесты: анализатор надёжно детектирует появление функции `hasOwn`, стрелочной функции `hasOwn` и вызовов `hasOwnProperty.call`.
- **К2 (поведение через публичные функции: свойство из прототипа `Object.create({ ... })` не принимается за собственное):**
  Поведением проверены ВСЕ 10 файлов из постановки задачи (для каждого места, где от этой проверки зависит исход запроса):
  1. `scoped-count.ts` (`buildScopedCountQuery`):
     - Обязательные свойства (`tenantColumn`, `table`, `deletedAtColumn`, `allowedColumns`) на прототипе спецификации отклоняются с `ValidationError`.
     - Опциональные поля (`after: true`, `includeDeleted: true`) на прототипе спецификации игнорируются (`after` не вызывает отказа, `deleted_at IS NULL` сохраняется).
     - Объекты `Object.create(null)` со своими свойствами обрабатываются штатно.
  2. `scoped-select.ts` (`buildScopedSelectQuery`):
     - Обязательное поле `table` на прототипе отклоняется.
     - Опциональные поля (`whereEquals`, `limit`) на прототипе игнорируются и не попадают в SQL.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  3. `entity-record-count-delete.ts` (`buildEntityRecordCount`, `buildEntityRecordDelete`):
     - В `buildEntityRecordCount`: поле фильтра (`field`, `fieldKey`, `key`) из прототипа не принимается за собственное и приводит к `ValidationError`.
     - В `buildEntityRecordDelete`: обязательный `id` из прототипа отклоняется с `ValidationError` (`field: 'id'`).
     - В `buildEntityRecordDelete`: `deletedAt` из прототипа не переопределяет текущее время.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  4. `entity-record-select.ts` (`buildEntityRecordSelect`):
     - Обязательный `tenantId` из прототипа отклоняется.
     - Свойства фильтра `fieldKey` и оператор `op` из прототипа не принимаются за собственные и отклоняются.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  5. `entity-record-write.ts` (`buildEntityRecordInsert`, `buildEntityRecordUpdate`):
     - В `buildEntityRecordInsert`: свойства из прототипа `fields` не попадают в значения записи в БД.
     - В `buildEntityRecordInsert`: `id` из прототипа spec не принимается за явный id.
     - В `buildEntityRecordUpdate`: обязательный `id` из прототипа отклоняется; свойства из прототипа `fields` не попадают в обновление.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  6. `entity-type-field-queries.ts` (`buildEntityTypeSelect`, `buildFieldDefinitionSelect`, `buildFieldDefinitionInsert`, `buildFieldDefinitionUpdate`):
     - В `buildEntityTypeSelect`: обязательный `tenantId` из прототипа отклоняется.
     - В `buildFieldDefinitionSelect`: опциональный `key` из прототипа игнорируется и не добавляется в WHERE.
     - В `buildFieldDefinitionInsert`: обязательный `key` из прототипа отклоняется.
     - В `buildFieldDefinitionUpdate`: поля обновления из прототипа игнорируются (нет полей для обновления -> ошибка).
     - Спецификации `Object.create(null)` обрабатываются штатно.
  7. `inbox-queries.ts` (`buildInboxClaim`, `buildInboxLookup`):
     - В `buildInboxClaim`: обязательный `consumer` из прототипа отклоняется с `required`.
     - В `buildInboxClaim`: опциональный `eventType` из прототипа игнорируется и не попадает в колонки INSERT.
     - В `buildInboxLookup`: обязательный `idempotencyKey` из прототипа отклоняется.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  8. `installed-module-queries.ts` (`buildInstalledModuleSelect`, `buildInstalledModulesSelect`, `buildInstalledModuleUpsert`, `buildInstalledModuleDelete`):
     - В `buildInstalledModuleSelect`: обязательный `module_id` из прототипа отклоняется.
     - В `buildInstalledModuleSelect`: устаревшее имя `tenantId` на прототипе не вызывает ложный отказ `legacy camelCase`.
     - В `buildInstalledModuleUpsert`: обязательный `service_url` из прототипа отклоняется.
     - В `buildInstalledModulesSelect`: опциональный `state` из прототипа игнорируется и не попадает в WHERE.
     - В `buildInstalledModuleDelete`: обязательный `tenant_id` из прототипа отклоняется.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  9. `module-settings-queries.ts` (`buildModuleSettingsSelect`, `buildModuleSettingsUpsert`, `buildModuleSettingsDelete`):
     - В `buildModuleSettingsSelect`: обязательный `moduleId` из прототипа отклоняется.
     - В `buildModuleSettingsUpsert`: обязательный `values` из прототипа отклоняется.
     - В `buildModuleSettingsDelete`: обязательный `tenantId` из прототипа отклоняется.
     - Спецификации `Object.create(null)` обрабатываются штатно.
  10. `outbox-queries.ts` (`buildOutboxInsert`, `buildOutboxClaim`, `buildOutboxUpdate`):
      - В `buildOutboxInsert`: обязательный `idempotencyKey` из прототипа отклоняется.
      - В `buildOutboxInsert`: опциональный `partitionKey` из прототипа игнорируется.
      - В `buildOutboxClaim`: опциональный `limit` из прототипа игнорируется (сохраняется дефолтный LIMIT).
      - В `buildOutboxUpdate`: обязательный `id` из прототипа отклоняется.
      - Спецификации `Object.create(null)` обрабатываются штатно.

### Дисциплина ролей (PAIRED-TESTING.md) и правила
- Тестировщик создал и модифицировал исключительно файлы тестов (`packages/db/tests/native-hasown.test.ts`) и документацию полосы (`agents/pair6/**`). Файлы реализации `packages/db/src/**` не читались и не изменялись.
- Соблюдено правило 5: единая функция нормализации путей `normalizePath` с заменой `\` на `/` на уровне файла для совместимости Windows/Linux.
- Соблюдено правило 6: быстрый прогон in-process (тест выполняется за ~640 мс при лимите 20 с).
