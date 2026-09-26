# Post-merge audit — grok — dc95c7e5

- **Аналитик:** grok
- **Диапазон:** `68aad848b4eb5202c18b025619e21e669937d9d6..dc95c7e5a9e34ae6a84abfbf94d46322a92975de`
- **Короткий SHA:** `dc95c7e5`
- **Merge tip:** dc95c7e5 — Merge PR #857 `Задачи: isObj→isRecord (pair), разбор заголовков (pair3), разрешённые столбцы (pair6); У-35 отмечен`
- **Код в диапазоне:** сведение хелперов (`fail`, `isValidFieldType`, `isUnsafeKey`, `requiredText`, `compareAsc`, `snakeToCamel`/`camelToSnake`, `Object.hasOwn`), снятие безусловного `MockCRMService` с экрана контактов (FND-UI-12), перенос моков в `@krona/contracts/testing`, прямые реэкспорты UI вместо файлов-прокладок, нижние границы обхода хранилища (FND-TEST-1). Документы задач в этот разбор поведения не входили.
- **Дата:** 2026-09-26
- **Инструменты:** `git diff`/`git show` диапазона; нормализация механических замен (`hasOwn` → `Object.hasOwn`, перенос тел функций) и повторное сравнение; локальная симуляция ветки `applyEnvOverrides` для ключа `__proto__` при разделителе по умолчанию `__`; проверка `process.env['__proto__']` и объектного литерала теста в Node 22. Зависимости репозитория не ставились, vitest не гонялся.

До собственных выводов отчёты других аналитиков не читались.

## Находки

### 1. Низкая — `applyEnvOverrides` больше не игнорирует переменную окружения `__proto__`, а записывает её как поле `proto`

**Суть:** в FND-CFG-42 из условия до разбиения ключа убран вызов `isUnsafeKey(targetKeyLower)`. Для `constructor` и `prototype` это ничего не меняет: после `split` сегмент совпадает с опасным именем и отсекается `segments.some(isUnsafeKey)`. Для `__proto__` при разделителе по умолчанию `__` (строка 124–127) ключ **содержит сам разделитель**. `'__proto__'.split('__')` даёт `['', 'proto', '']`, пустые куски выбрасываются, остаётся сегмент `proto`. Он не входит в `isUnsafeKey`, ранние проверки `startsWith`/`endsWith`/`includes` ищут `__proto__` плюс ещё один разделитель (`__proto____`) и тоже не срабатывают. Значение записывается в конфиг.

Контракт функции в том же файле (строка 103): ключи `__proto__`, `constructor`, `prototype` игнорируются. Раньше целое имя `__proto__` отсекалось до `split`. Загрязнения `Object.prototype` при этом нет: пишется обычное поле `proto`.

**Место:** `packages/config/src/env-overrides.ts:167-190` (снятая проверка стояла первой в том же `if` на строке 167; запись идёт ниже, после фильтра сегментов)

**Сценарий отказа:**
1. В окружении процесса есть собственный ключ `__proto__` (у `process.env` это возможно: `Object.hasOwn(process.env, '__proto__') === true`, значение читается как строка). Либо вызывающий передаёт такой ключ через `Object.create(null)`, а не через литерал.
2. `applyEnvOverrides({}, env)` при разделителе по умолчанию.
3. Было: `{}` (ключ проигнорирован). Стало: `{ proto: '<значение переменной>' }`.
4. То же для `__PROTO__` (перед сравнением ключ приводится к нижнему регистру).
5. `constructor` и `prototype` по-прежнему дают `{}`. Вложенные `__PROTO____POLLUTED` и `CONSTRUCTOR__PROTOTYPE__POLLUTED` по-прежнему отбрасываются ранней проверкой или фильтром сегментов. Прототип объекта результата остаётся `Object.prototype`.

Почему зелёный прогон это не ловит: `packages/config/tests/env-overrides.test.ts:418-427` («ignores top-level prototype pollution keys») передаёт `'__proto__': 'evil'` **литералом**. В литерале этот ключ не становится собственным (`Object.keys` такого объекта — только `constructor` и `prototype`), так что ветка `__proto__` в тесте не исполняется. Утверждения проверяют, что прототип не загрязнён и что `result` определён, а не что результат равен `{}`. Новые проверки `packages/config/tests/one-unsafe-key.test.ts` гоняют `isUnsafeKey` / `getConfigPath` / `setConfigPath`, но не этот вход `applyEnvOverrides`.

**Уверенность:** подтверждено (симуляция той же развилки на Node 22: старая проверка → `{}`, новая → `{"proto":"yes"}`, `getPrototypeOf(result) === Object.prototype`; отдельно `process.env['__proto__']` виден в `Object.keys`)
**Severity:** низкая (это не запись в прототип и не обход арендатора; ломается именно обещание «ключ игнорируется» для одного имени, которое само состоит из разделителя по умолчанию)

## Проверенные области — чисто

### Деньги / bigint / графики

Проверил денежный путь в диффе. Чисто.

- Сведение `fail` в `packages/core/src/field-coerce.ts` не трогает разбор `money`/`integer`: по-прежнему отказ через `ValidationError`, без `Number` / `parseFloat` / `toFixed`. В диффе нет новых `parseFloat` / `toFixed` / `Number(` на денежном пути.
- `packages/contracts/testing/index.ts` (бывший `src/mock`) держит `amount_minor` строкой (`'100000'`, `'50000'`, `'0'`). Это тестовый вход, не боевой рантайм.
- Графики не менялись по существу. Удалены только файлы-прокладки по две строки (`packages/ui/src/components/DonutChart.tsx`, `RevenueOrdersChart.tsx`, `MetricTile.tsx` и соседние). `packages/ui/src/index.ts` теперь экспортирует те же символы из `dashboard/` и `history/`. Тел `RevenueOrdersChart` / `DonutChart` в диапазоне нет.

### Изоляция арендаторов / SQL / RLS / секреты / непроверенный ввод

Проверил запросы `packages/db/src` и экран контактов. Чисто по утечке и SQL.

- Замены `hasOwn` → `Object.hasOwn` в `entity-record-*`, `entity-type-field-queries`, `inbox-queries`, `outbox-queries`, `module-settings-queries`, `installed-module-queries`, `scoped-select`, `scoped-count` после нормализации совпадают со старым `Object.prototype.hasOwnProperty.call`. Оба варианта не ходят по прототипу и падают на `null`. Фильтр арендатора (`tenantId` / `tenant_id`) и allowlist столбцов на месте.
- `snakeToCamel` / `camelToSnake` перенесены в `packages/db/src/name-case.ts` байт в байт из четырёх копий (`/_([a-z])/` + `toUpperCase`, `/([A-Z])/` + `toLowerCase`). Это не `toLocale*`: ` 'i'.toUpperCase() === 'I' `, турецкий `İ` даёт только `toLocaleUpperCase('tr')`. Для ASCII-имён столбцов (`tenant_id` → `tenantId` → `tenant_id`) круг замкнут. Склеивания SQL в этом диффе нет.
- Секретов в диффе нет. Строки вроде `test-access-token` и `cursorSecret` в тестах — фикстуры.
- `ContactsScreen` без токена больше не подставляет `MockCRMService`. `hasAccess` ложен, список не запрашивается, карточка по хешу `#/crm/:id` не открывается (`selectedContactId && hasAccess`). Ключи `contacts.noAccessTitle` / `noAccessDescription` уходят в `t()`, не в сырой ввод. Вкладка «Компании» по-прежнему монтирует `CompaniesScreen` без этого флага — так было и раньше; клиент компаний ходит в API (или в демо только при `isDemoMode()`, по умолчанию выключен), безусловный мок контактов туда не вернулся.

### Локали ru/en и пояс хоста

Проверил новые строки и сравнения. Чисто.

- `locales/ru/crm.json` и `locales/en/crm.json` получили одну пару: `contacts.noAccessTitle`, `contacts.noAccessDescription`. Других каталогов локалей нет.
- `compareAsc` — сравнение `<` / `>`, не `localeCompare`. Три копии в `module-events`, `module-snapshot`, `ui-extensions` заменены импортом без смены тела.
- `requiredText` по-прежнему `trim()` + длина, без `Date` и без локали хоста.
- `toUpperCase` / `toLowerCase` в `name-case` не зависят от локали хоста (проверено рядом с `toLocaleUpperCase('tr')`).
- `new Date().toISOString()` в билдерах удаления/outbox в диффе не добавлялся (контекст старых строк). В тестовых моках `toISOString()` — UTC.

### Сведение хелперов — поведение вызовов

Проверил потребителей. Чисто, кроме находки 1.

- `fail` (`packages/core/src/fail.ts`): `message` остаётся `'VALIDATION_ERROR'`, поле и причина лежат в `details`. Подмена `error.message`, из-за которой задачу возвращали, снята. Третий аргумент нужен только `field-validation-rules.ts` и там это `{ rule: '...' }` без `field`/`reason`. Порядок ключей в `details` стал `{ ...extra, field, reason }` вместо `{ field, reason, ...extra }`: для реальных вызовов набор полей тот же (`field`, `reason`, `rule`), явные `field`/`reason` больше нельзя затереть через `extra`. Читатели ходят по имени поля, не по позиции ключа в JSON.
- `isValidFieldType` зовёт `validateFieldDefinition` с ключом `dummy` и подписью `dummy`. Оба проходят `KEY_RE` и не зарезервированы; прежние зонды `type_probe` / `dummy` давали тот же `ok` на семи видах поля и отказ на прочих строках. Побочного `defaultValue` у зонда нет.
- `isUnsafeKey` — те же три равенства. В `get-path`, `set-path`, `merge-layers`, `settings-storage`, `settings-migrate`, `settings-defaults` вызов сохранён, `settings-defaults` реэкспортирует ту же функцию. Ранний `isUnsafeKey(targetKeyLower)` убран только в `env-overrides` — это находка 1.
- Повторный `export { isUnsafeKey }` из `packages/config/src/index.ts` и `server.ts` рядом с `export *` из `settings-defaults` — явный экспорт перекрывает звёздный, связывание одно и то же.

### Вакуумные тесты и регрессии обхода

Проверил новые тесты на `skip` / `it.fails` / проглоченный отказ. Чисто, кроме слепоты старого теста из находки 1.

- `it.skip` / `test.skip` / `it.fails` / `it.todo` в новых файлах нет.
- `catch` в `apps/api/tests/one-required-text.test.ts` сохраняет ошибку и проверяет `ValidationError` с `field` и `reason`, а не глотает её.
- Нижние границы обхода (`tests/repo-walk.ts`, `tests/repo-walk.test.ts`, `tests/doc-stats.test.ts`) больше не `> 0`: 418 / 220 / 324 / 36 файлов и пороги документов. Отдельный фикстурный корень с одним файлом обязан упасть с текстом «ожидалось не менее N, найдено 1».
- `packages/ui/tests/public-entry.test.tsx` сверяет полный список рантайм-экспортов и что в `components/` не осталось файла из одного реэкспорта. `not.toThrow` на пустом рендере слабый сам по себе, но стоит рядом с этой сверкой, а не вместо проверки поведения денег.
- Сторож `tests/repeat-guard.ts` занёс семь сведённых символов с областью каталога. Это проверка «одна копия», не подмена денежного или SQL-утверждения.

### Прочее по FND-UI-12

Боевые входы `packages/contracts/src/index.ts` и `index.browser.ts` больше не экспортируют `./mock`. Тест `packages/contracts/tests/mock.test.ts` импортирует оба входа и проверяет, что среди экспортов нет имён на `Mock`. `ContactsScreen` без токена не рисует `John Doe`. Демо-контакты в `contacts-api-client.ts` в этот дифф не входили и включаются только через `isDemoMode()` (по умолчанию ложь), не через удалённый безусловный мок.
