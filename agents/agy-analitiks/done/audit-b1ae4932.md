# Пост-мерж аудит: b1ae4932 (agy-analitiks)

- **Диапазон аудита:** `90eb645faadae5f5016bb0f7b69dc546fbefc1ff..b1ae49326a0667df012fdd0998c5e08a48c90989`
- **Короткий SHA:** `b1ae4932`
- **Влитые Pull Requests в диапазоне:**
  - **PR #249:** `feat(api): buildModuleSnapshot (FND-API-10)` от ветки `pair3/module-snapshot`
  - **PR #250:** `chore(agents): раздать pair-1 FND-CTR-5 и pair-2 FND-CFG-7` (#250) от ветки `dispatch/ctr5-cfg7`
  - **PR #251:** `fix(agents): перенести FND-CTR-5 в полосу pair — первая пара читает agents/pair/` (#251) от ветки `fix/pair1-lane`
- **Коммиты в диапазоне:**
  - `b1ae493` Merge pull request 'fix(agents): перенести FND-CTR-5 в полосу pair' (#251) from fix/pair1-lane into main
  - `4e2837e` fix(agents): перенести FND-CTR-5 в полосу pair — первая пара читает agents/pair/
  - `dd36f06` Merge pull request 'chore(agents): раздать pair-1 FND-CTR-5 и pair-2 FND-CFG-7' (#250) from dispatch/ctr5-cfg7 into main
  - `3cca4e2` docs: обновить метаданные комплекта после двух новых заданий
  - `23ae872` chore(agents): раздать pair-1 FND-CTR-5 и pair-2 FND-CFG-7
  - `06aed7b` Merge pull request 'feat(api): buildModuleSnapshot (FND-API-10)' (#249) from pair3/module-snapshot into main
  - `989a338` chore(pair3): перенести задачу FND-API-10 в done после успешного гейта
  - `c707885` chore(pair3): перенести задачу FND-API-10 в review с отчётом кодера
  - `7247e39` feat(api): реализовать buildModuleSnapshot (FND-API-10)
  - `0f264de` test(api): добавить тесты buildModuleSnapshot (FND-API-10)
  - `cdf91bc` feat(api): опубликовать поверхность buildModuleSnapshot (FND-API-10)
- **Затронутые файлы:**
  - `VALIDATION-REPORT.md`
  - `agents/pair/coder-inbox/FND-CTR-5-manifest-diff.md` *(перенесён из pair1/coder-inbox)*
  - `agents/pair2/coder-inbox/FND-CFG-7-settings-migrate.md` *(новый файл задания)*
  - `agents/pair3/coder-inbox/FND-API-10-module-snapshot.md` *(удалён)*
  - `agents/pair3/done/FND-API-10-module-snapshot.md` *(добавлен)*
  - `apps/api/src/module-snapshot.ts` *(новый модуль)*
  - `apps/api/tests/module-snapshot.test.ts` *(новый тестовый файл)*
- **Аналитик:** `agy-analitiks` (независимая панель аналитиков)
- **Дата:** 2026-09-14

---

## 1. Резюме

В данном диапазоне слияний в `main` влиты три пулл-реквеста:
1. **PR #249 (FND-API-10):** Реализация чистой проекционной функции `buildModuleSnapshot` в `apps/api/src/module-snapshot.ts` и комплекта из 78 тестов в `apps/api/tests/module-snapshot.test.ts`. Модуль агрегирует состояние хоста модулей из четырёх базовых структур (`table`, `registry`, `eventRoutes`, `uiExtensions`) в единый снимок `ModuleSnapshot` для панели управления и диагностики без обращения к БД и сети.
2. **PR #250:** Диспетчеризация двух новых заданий фундамента: `FND-CTR-5` (расчёт diff манифестов при обновлении модулей) и `FND-CFG-7` (миграция значений настроек при смене схемы). Обновление счётчика документации в `VALIDATION-REPORT.md` (346 → 348).
3. **PR #251:** Корректировка каталога задания `FND-CTR-5`: перенос из `agents/pair1/coder-inbox/` в каноническую полосу первой пары `agents/pair/coder-inbox/`.

### Сводка по контрольным направлениям:
- **Деньги и количества:** **Чисто.** Операции с денежными суммами, валютами и балансами в изменениях отсутствуют. Все количественные метрики (`totalModules`, `enabledModules`, `danglingConsumedCount`, `permissionCount`, `emittedEventCount`, `uiSlotCount`) являются строгими неотрицательными целыми числами, вычисляемыми инкрементом `+ 1`, `+= 1` либо через `.length`. Функции `parseFloat`, `toFixed`, `parseInt` и небезопасные преобразования `Number(raw)` над сырым вводом не используются.
- **Безопасность, изоляция арендаторов, SQL, секреты, отражение ввода:** **Чисто.** Прямой доступ к SQL/БД отсутствует. Модуль выполняет проекцию без сохранения конфиденциальных данных: конкретные имена прав, событий и UI-компонентов не включаются в результирующий снимок (включаются только идентификаторы модулей и агрегированные счётчики), что подтверждено специализированным тестом. Ошибки `ValidationError` возвращают строго статические литералы `{ field, reason: 'invalid_type' }` без отражения сырых значений. Реализована полная prototype-safety (`Object.prototype.hasOwnProperty.call`, корректная поддержка `Object.create(null)`). Результат глубоко заморожен (`Object.freeze`), входные данные не мутируются.
- **Локали, таймзоны и детерминизм:** **Чисто.** Сортировка записей `modules` по возрастанию `moduleId` реализована через функцию `compareAsc` с операторами `<` и `>`, строго без `localeCompare`. Зависимости от часовых поясов хоста или системной локали (`Intl`, `Date`) отсутствуют.
- **Тесты и регрессии:** Все 78 тестов `apps/api/tests/module-snapshot.test.ts` активны и проходят успешно. Общий тестовый сьют монорепозитория зелёный (131 файл, 3705 passed, 1 skipped по условию отсутствия тестовой БД). Линтер (`eslint .`) и тайпчек (`tsc --build`) чистые (0 ошибок).
- **Находки:** Обнаружен пробел покрытия в тестах тестера (**TEST-GAP-1**): валидация структуры элементов внутри массивов `modules`, `permissions`, `routes`, `slots` полностью реализована кодером, но не покрыта негативными тестами в сьюте. Выявлено ослабленное объединение полей в тесте не-объектного входа (**TEST-GAP-2**), потенциальная коллизия при расхождении `id` и `moduleId` (**EDGE-1**), а также отсутствие реэкспорта в `apps/api/src/index.ts` (**OBS-1**).

### Сводная таблица находок:
| ID | Категория | Суть | Файл:строка | Severity | Уверенность |
|---|---|---|---|:---:|:---:|
| **TEST-GAP-1** | Тесты / Покрытие | Отсутствие тестов на валидацию элементов внутри массивов `table.modules`, `registry.permissions`, `eventRoutes.routes`, `uiExtensions.slots` | `apps/api/tests/module-snapshot.test.ts:229-365`, `apps/api/src/module-snapshot.ts:61-78, 93-105, 123-150, 165-191` | **Low** | Подтверждено |
| **TEST-GAP-2** | Тесты / Контракт | Ослабленное утверждение поля ошибки `expect(['input', 'table']).toContain(...)` | `apps/api/tests/module-snapshot.test.ts:224` | **Low** | Подтверждено |
| **EDGE-1** | Контракт / Идентификаторы | Безусловный приоритет `moduleId` над `id` в `table.modules` при их несовпадении | `apps/api/src/module-snapshot.ts:67-70, 231-233` | **Low** | Подтверждено |
| **OBS-1** | Архитектура / Публичный API | Функция `buildModuleSnapshot` не реэкспортирована в `apps/api/src/index.ts` | `apps/api/src/index.ts:1-88` | **Info** | Подтверждено |
| **OBS-2** | Документация / Сборка | Счётчик `VALIDATION-REPORT.md` (348) синхронизирован с git-деревом; влияние локальной сборки `apps/admin/dist/ASSETS.md` на `check:docs` | `VALIDATION-REPORT.md:16`, `scripts/check-docs.mjs:24` | **Info** | Подтверждено |

---

## 2. Деньги и количества (Money & Precision)

- **Проверено:** `apps/api/src/module-snapshot.ts`, `apps/api/tests/module-snapshot.test.ts`, `VALIDATION-REPORT.md`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. Финансовые типы данных (`Money`, балансы, валюты, цены) в изменённом коде отсутствуют.
  2. Запрещённые операции с плавающей точкой (`parseFloat`, `toFixed`, `Math.round`, `Number(raw)`) не используются.
  3. Все числовые поля в возвращаемом объекте снимка представляют собой счётчики:
     - `totalModules = entries.length`: целое неотрицательное число (`number`);
     - `enabledModules`: инкрементируется `enabledModules += 1` при `entry.enabled === true`, строго целое;
     - `danglingConsumedCount = danglingConsumed.length`: длина массива, целое неотрицательное число;
     - `permissionCount`: вычисляется инкрементом `count + 1` в `Map<string, number>`, по умолчанию `0`;
     - `emittedEventCount`: инкрементируется `count + 1` в `Map<string, number>`, по умолчанию `0`;
     - `uiSlotCount`: количество уникальных слотов, куда модуль вносит вклад (через `slotModuleIds = new Set<string>()`), инкрементируется `count + 1` в `Map<string, number>`, по умолчанию `0`.
  4. Тест `Requirement 10: Counter integrity and integer types` (`apps/api/tests/module-snapshot.test.ts:914-948`) явно валидирует, что все 6 числовых полей удовлетворяют предикату `Number.isInteger(x)` и `x >= 0`.

---

## 3. Изоляция арендаторов, RLS, SQL, секреты, отражение ввода

- **Проверено:** `apps/api/src/module-snapshot.ts`, `apps/api/tests/module-snapshot.test.ts`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. **Изоляция и SQL:**
     - Модуль является чистой функцией трансформации данных памяти (`in-memory projection`). Взаимодействие с базой данных, построение SQL-запросов и работа с пулом соединений отсутствуют.
  2. **Защита от утечки секретов и метаданных (Privacy Invariant):**
     - В соответствии со спецификацией FND-API-10 снимок предназначен для операторской панели, но может передаваться по сети и попадать в журналы.
     - Модуль строго фильтрует внутреннее наполнение структур:
       - Имена разрешений (`permission`) агрегируются только в количество `permissionCount`;
       - Имена событий (`event`, `consumedBy`) агрегируются только в `emittedEventCount` и `danglingConsumedCount`;
       - Имена компонентов (`component`) и идентификаторы слотов агрегируются только в `uiSlotCount`.
       - Никакие значения настроек, токены или полезная нагрузка модулей в снимок не включаются.
     - Тест `Security and Privacy Requirements` (`apps/api/tests/module-snapshot.test.ts:771-820`) проверяет, что при сериализации `JSON.stringify(result.value)` строки `confidential.internal.finance.write`, `auth.vault.key.rotated` и `TopSecretInternalFinancialPanelWidget` отсутствуют в результирующем JSON.
  3. **Защита от отражения ввода (No Reflected Input):**
     - Все возвращаемые ошибки `ValidationError` формируются исключительно со статическими строковыми литералами:
       - `field`: `'input'`, `'table'`, `'registry'`, `'eventRoutes'`, `'uiExtensions'`.
       - `reason`: `'invalid_type'`.
     - Значения входных параметров ни при каких условиях не интерполируются в сообщение об ошибке или поля `details`.
     - Тест на строках 178–194 подтверждает, что при передаче строки `SUPER_SECRET_DIAGNOSTIC_PAYLOAD_XYZ` ошибка не содержит этого значения ни в `message`, ни в `details`.
  4. **Безопасность прототипов (Prototype Safety):**
     - Для всех проверок свойств используется локальный хелпер `hasOwn(obj, prop)`:
       ```ts
       function hasOwn(obj: object, prop: string): boolean {
         return Object.prototype.hasOwnProperty.call(obj, prop);
       }
       ```
     - Входные объекты без прототипа (`Object.create(null)`) поддерживаются без генерации `TypeError` (проверено тестом на строках 893–912).
     - Свойства из цепочки прототипов (`Object.prototype`) игнорируются.
     - Для счётчиков используются экземпляры `Map<string, number>`, что исключает коллизии ключей со спецсвойствами (`__proto__`, `constructor`, `toString`).
  5. **Иммутабельность:**
     - Результирующий объект заморожен на всех уровнях: корневой объект `Object.freeze({...})`, массив `Object.freeze(entries)` и каждая запись `Object.freeze({...})`.
     - Входные объекты и массивы не мутируются: сортировка вызывается на свежесозданном массиве `entries.sort(...)`.

---

## 4. Локали, таймзоны и окружение хоста

- **Проверено:** `apps/api/src/module-snapshot.ts`, `apps/api/tests/module-snapshot.test.ts`.
- **Статус:** **Чисто.**
- **Детали проверки:**
  1. Пользовательские строки интерфейса в модуле отсутствуют (инфраструктурный API-модуль).
  2. **Детерминизм сортировки:**
     - Спецификация FND-API-10 требует упорядочивания модулей по возрастанию `moduleId` с прямым запретом на `localeCompare`.
     - Реализован строгий компаратор по кодовым точкам Unicode:
       ```ts
       function compareAsc(a: string, b: string): number {
         if (a < b) return -1;
         if (a > b) return 1;
         return 0;
       }
       ```
     - Тест на строках 634–654 валидирует, что `'ru.krona.Zebra'` предшествует `'ru.krona.alpha'` (код ASCII 90 < 97), тогда как стандартный `localeCompare` поместил бы `'alpha'` раньше.
     - Тест на строках 656–690 проверяет полную воспроизводимость порядка модулей независимо от исходного порядка во входном массиве.
  3. Зависимости от системных часов хоста, `Date.now()`, временных зон или настроек `Intl` отсутствуют.

---

## 5. Тесты, регрессии и вакуумные проверки

- **Проверено:** `apps/api/tests/module-snapshot.test.ts`, общий тестовый прогон.
- **Статус:** **Замечаний нет (за исключением пробелов негативного покрытия).**
- **Детали проверки:**
  1. **Статус сьюта:**
     - Тесты пакета `apps/api/tests/module-snapshot.test.ts`: 78 из 78 passed (время выполнения ~45 мс).
     - Полный тестовый прогон монорепозитория: 131 файл, 3705 passed, 1 skipped (`apps/api/tests/orders-isolation.test.ts` пропускается при отсутствии переменных тестовой БД).
  2. **Анализ вакуумных проверок:**
     - Конструкции `it.skip`, `describe.skip`, `it.todo`, `it.fails`, `xit`, `xdescribe` в новом тестовом файле отсутствуют.
     - Все ассерты внутри блоков `if (isOk(res))` и `if (isErr(res))` предваряются обязательными проверками `expect(isOk(res)).toBe(true)` / `expect(isErr(res)).toBe(true)`. При возврате неожиданного варианта `Result` тест гарантированно падает на внешнем ассерте.
  3. **Исправление фикстуры тестером (коммит `989a338`):**
     - В коммите `989a338` тестер устранил ошибку в собственном тесте `never throws on arbitrary, malformed, or cyclic inputs`: фикстура `createEmptyInput().table` возвращала замороженный объект, поэтому мутация `cyclicInField.table.cyclic = ...` падала с `TypeError: Cannot add property cyclic, object is not extensible` до вызова целевой функции. Тестер создал незамороженный объект `cyclicTable = { modules: [] }`, корректно восстановив проверку циклической ссылки.

---

## 6. Детальные находки

### TEST-GAP-1. Отсутствие негативных тестов на валидацию элементов внутри входных массивов

1. **Суть проблемы:**
   В блоке тестов `Requirement 1: Input structure and field validation` (`apps/api/tests/module-snapshot.test.ts:229-365`) тестировщик проверяет только верхнеуровневую форму полей `table`, `registry`, `eventRoutes`, `uiExtensions` и то, что их свойства `modules`, `permissions`, `routes`, `slots` являются массивами (передаются `null`, `'not-an-array'`, `123`, `{}`).
   При этом в тестах **полностью отсутствуют кейсы с некорректными элементами внутри этих массивов**:
   - `table.modules`: не проверяются элементы вида `null`, `123`, объекты без `id`/`moduleId`, объекты с нестроковым `apiPrefix`, объекты с небулевым `enabled`.
   - `registry.permissions`: не проверяются элементы без `permission` или `moduleId`, либо с нестроковыми типами этих полей.
   - `eventRoutes.routes`: не проверяются элементы с нестроковыми `event` или `emittedBy`, не-массивом `consumedBy`, нестроковыми элементами `consumedBy`.
   - `eventRoutes.danglingConsumed`: не проверяются нестроковые элементы массива (например, `[123]`).
   - `uiExtensions.slots`: не проверяются слоты с нестроковым `slot`, не-массивом `contributions`, невалидными объектами в `contributions`.

2. **Файл:строка:**
   - `apps/api/tests/module-snapshot.test.ts:229-365` (сьют тестов на валидацию)
   - `apps/api/src/module-snapshot.ts:61-78, 93-105, 123-150, 165-191` (код валидации внутренних элементов)

3. **Сценарий отказа (риск скрытой регрессии):**
   Кодер добросовестно написал защитный код валидации элементов массивов в `module-snapshot.ts`. Однако, если будущий рефакторинг случайно удалит или сломает циклы валидации элементов (например, строки 61–78), существующий тестовый набор останется на 100% зелёным, пропустив регрессию в `main`.

4. **Уверенность:** Подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Тестировщику пары 3 добавить параметризованные тесты с некорректными записями внутри массивов (например, `table: { modules: [null] }`, `registry: { permissions: [{ permission: 123 }] }`).

---

### TEST-GAP-2. Ослабленное утверждение поля ошибки `expect(['input', 'table']).toContain(...)`

1. **Суть проблемы:**
   В тесте валидации не-объектного входа на строке 224 файла `apps/api/tests/module-snapshot.test.ts`:
   ```ts
   expect(['input', 'table']).toContain(result.error.details.field);
   ```
   Тестер использовал объединение допустимых полей `['input', 'table']` вместо точного ожидания поля `'input'`. Это произошло из-за того, что спецификация FND-API-10 требовала `err(field:<имя>, reason:'invalid_type')`, и тестер на этапе написания тестов допускал, что кодер может вернуть ошибку как по корневому объекту (`'input'`), так и по первому обязательному полю (`'table'`).

2. **Файл:строка:**
   - `apps/api/tests/module-snapshot.test.ts:224`
   - `apps/api/src/module-snapshot.ts:43`

3. **Сценарий отказа:**
   Если функция `buildModuleSnapshot(null)` вернёт ошибку с полем `table` (что семантически неверно, так как весь вход не является объектом), тест не зафиксирует эту ошибку контракта.

4. **Уверенность:** Подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Уточнить ассерт до строгого `expect(result.error.details.field).toBe('input')`.

---

### EDGE-1. Безусловный приоритет `moduleId` над `id` в `table.modules` при их несовпадении

1. **Суть проблемы:**
   В интерфейсе `MountedModule` (`apps/api/src/module-route.ts:4-7`) каноническим идентификатором модуля является поле `id: string`. Поля `moduleId` в `MountedModule` нет.
   В `apps/api/src/module-snapshot.ts:231-233`:
   ```ts
   const moduleId = (hasOwn(m, 'moduleId') && typeof m.moduleId === 'string'
     ? m.moduleId
     : m.id) as string;
   ```
   Если объект модуля содержит одновременно оба свойства с различными значениями, реализация отдаёт приоритет свойству `moduleId`. В результате в снимок попадает `moduleId`, а канонический `id` игнорируется.

2. **Файл:строка:**
   - `apps/api/src/module-snapshot.ts:67-70, 231-233`
   - `apps/api/src/module-route.ts:4-7`

3. **Сценарий отказа:**
   - **Вход:**
     ```ts
     const input = {
       table: {
         modules: [
           { id: 'ru.krona.catalog', moduleId: 'ru.krona.spoofed', apiPrefix: '/api/v1/catalog', enabled: true }
         ]
       },
       registry: { permissions: [] },
       eventRoutes: { routes: [], danglingConsumed: [] },
       uiExtensions: { slots: [] }
     };
     const snap = buildModuleSnapshot(input);
     ```
   - **Результат:** `snap.value.modules[0].moduleId === 'ru.krona.spoofed'`. Модуль `ru.krona.catalog` в снимке не отображается, метрики собираются по подставному идентификатору.

4. **Уверенность:** Подтверждено.
5. **Severity:** Low.
6. **Рекомендация:** Если присутствуют оба поля и они не равны (`hasModuleId && hasId && m.moduleId !== m.id`), возвращать ошибку валидации `invalid_type`, либо использовать `m.id` как приоритетное каноническое поле `MountedModule`.

---

### OBS-1. Отсутствие реэкспорта `buildModuleSnapshot` в `apps/api/src/index.ts`

1. **Суть проблемы:**
   Модуль `apps/api/src/module-snapshot.ts` и типы `ModuleSnapshot`, `ModuleSnapshotEntry`, `ModuleSnapshotInput` не экспортируются из корневой точки входа `apps/api/src/index.ts`.
2. **Файл:строка:**
   - `apps/api/src/index.ts:1-88`
3. **Обоснование:**
   В задании `agents/pair3/done/FND-API-10-module-snapshot.md` в секции «Границы» было явно зафиксировано: *«Только apps/api/src/module-snapshot.ts + тесты. Ветка pair3/module-snapshot»*. Кодер строго соблюдал дисциплину границ задачи. Модуль является частью фундамента подсистемы хоста (наряду с `module-mount.ts`, `module-permissions.ts`, `module-events.ts`, `ui-extensions.ts`), которые пока не выведены в `index.ts` и будут объединены при подключении к панели управления и `server.ts`.
4. **Уверенность:** Подтверждено.
5. **Severity:** Info.

---

### OBS-2. Согласованность счётчика `VALIDATION-REPORT.md` и влияние локальной сборки на `check:docs`

1. **Суть проблемы:**
   В PR #250 коммитом `3cca4e2` значение в строке `Markdown-файлов всего` файла `VALIDATION-REPORT.md` было обновлено с 346 до 348 в связи с добавлением двух файлов заданий `FND-CTR-5` и `FND-CFG-7`.
   В дереве коммита `b1ae4932` количество отслеживаемых Git Markdown-файлов составляет ровно **348**.
   Однако при локальном запуске сборки (`npm run build`) создаётся файл `apps/admin/dist/ASSETS.md`, который попадает под обход `walk(ROOT)` в `scripts/check-docs.mjs` (скрипт не пропускает каталоги `dist/`). В результате после сборки `npm run check:docs` падает с сообщением о расхождении (348 vs 349).
2. **Файл:строка:**
   - `VALIDATION-REPORT.md:16`
   - `scripts/check-docs.mjs:24`
   - `agents/pair/ADD-PAIR-RUNBOOK.md:138-141`
3. **Обоснование:**
   Данное поведение задокументировано в `ADD-PAIR-RUNBOOK.md` (§7, п. 4). В CI на чистом чекауте без предварительной генерации артефактов в `dist/` проверка `check:docs` проходит успешно. На коммите `b1ae4932` метаданные в `VALIDATION-REPORT.md` корректны.
4. **Уверенность:** Подтверждено.
5. **Severity:** Info.

---

## 7. Заключение

Диапазон коммитов `90eb645f..b1ae4932` содержит качественную реализацию функции `buildModuleSnapshot` (PR #249), а также диспетчеризацию заданий фундамента (PR #250, PR #251). Код демонстрирует высокую культуру контрактного программирования:
- Полное соблюдение требований к деньгам и количествам (строгие целые счётчики, отсутствие плавающей точки);
- Надёжная изоляция, отсутствие утечек секретов и отражения ввода;
- Защита от prototype pollution и полная иммутабельность структур;
- Детерминированная сортировка по кодовым точкам Unicode без зависимости от локали хоста;
- Парные тесты без подавления ошибок.

Выявленные замечания носят характер превентивного улучшения полноты тестов (TEST-GAP-1, TEST-GAP-2) и уточнения поведения при неоднозначных идентификаторах (EDGE-1) и не блокируют эксплуатацию.
