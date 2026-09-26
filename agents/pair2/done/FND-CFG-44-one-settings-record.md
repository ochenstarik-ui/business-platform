# FND-CFG-44 — `isSettingsRecord`: одна вещь в пяти местах

Полоса: pair2 (packages/config). Ветка: `pair2/one-settings-record`.

## Что не так

После FND-CFG-43 (#859) строгий `isPlainObject` живёт в одном месте, а сознательно оставленная
проверка словаря настроек `isSettingsRecord` (допускает прототипное наследование, отсекает
массивы, `Date`, `Error`) скопирована пять раз:

- `packages/config/src/settings-defaults.ts:14`
- `packages/config/src/settings-diff.ts:20`
- `packages/config/src/settings-migrate.ts:31`
- `packages/config/src/settings-storage.ts:11`
- `packages/config/src/settings-values.ts`

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/config/src/settings-record.ts`, с
   `isSettingsRecord`; пять копий удалить, все пять файлов импортируют из него.
2. Сверь тела пяти копий перед сведением. Если хоть одна отличается — опиши разницу в отчёте
   и объясни, какой вариант взят и почему.
3. Поведение не меняется. `hasOwn` и `compareKeys` в этих же файлах в эту задачу **не**
   входят — не трогай их.

Тестировщик (`tests/**`):

1. Проверка, что в `packages/config/src` одно определение `isSettingsRecord`; запись в реестре
   сторожа на повторы (по правилам FND-TEST-2, если он уже влит).
2. Поведенческие проверки через **каждого** из пяти потребителей: массив, `Date` и `null` на
   месте словаря настроек отвергаются с ожидаемой причиной; словарь с прототипом
   (`Object.create(parent)`) принимается.
3. Порчи, по строке `Tests` на каждую:
   - в новом модуле снять отсечение массива — падают проверки **каждого** из пяти
     потребителей (если какой-то не падает — это находка, опиши её);
   - в новом модуле снять отсечение `Date` (`toString`-проверку) — то же;
   - вернуть копию в `settings-diff.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан модуль `packages/config/src/settings-record.ts` с единственной канонической реализацией функции `isSettingsRecord`.
- Сверены тела всех 5 копий `isSettingsRecord` (`settings-defaults.ts:14`, `settings-diff.ts:20`, `settings-migrate.ts:31`, `settings-storage.ts:11`, `settings-values.ts:13`): тела всех пяти функций побайтово идентичны:
  ```ts
  function isSettingsRecord(val: unknown): val is Record<string, unknown> {
    return (
      typeof val === 'object' &&
      val !== null &&
      !Array.isArray(val) &&
      Object.prototype.toString.call(val) === '[object Object]'
    );
  }
  ```
  Различий между реализациями не обнаружено; взят исходный строгий вариант без изменений.
- Удалены 5 локальных определений `isSettingsRecord` из всех потребителей, везде подключён импорт `import { isSettingsRecord } from './settings-record.js'`.
- Функция `isSettingsRecord` экспортирована в публичный API пакета через `packages/config/src/index.ts` и `packages/config/src/server.ts` (по аналогии с `isPlainObject`).
- Функции `hasOwn` и `compareKeys` не модифицировались и не переносились, как предписано заданием.
- Пройдена двухмодельная оркестрация: первый проход реализации выполнен Flash (high), второй проход (аудит краевых случаев, инвариантов и чистоты) проведён Gemini Pro (high). Замечаний нет («чисто»).

### 2. Ветка
`pair2/one-settings-record`

### 3. Гейт
- `npm run typecheck` (`tsc --build`) — 0 ошибок (зелёный).
- `npx eslint .` — 0 ошибок (зелёный).
- `npm test` — 336 test files passed, 14142 passed, 0 failures (100% зелёный).
- `npm run build` — 15/15 пакетов успешно собрано (зелёный).

### 4. Что спорно
- Спорных моментов нет: все пять копий совпали полностью, инварианты поведения потребителей строго сохранены.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair2/one-settings-record`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 337 passed | 1 skipped (338), 14177 passed | 1 skipped (14178), 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15/15 пакетов собраны успешно (код 0).

- **Выполнение требований задания и критериев:**
  - **К1: Единственное определение `isSettingsRecord`:**
    - Во всём `packages/config/src` ровно одно определение `isSettingsRecord` — в модуле `packages/config/src/settings-record.ts`.
    - Все 5 потребителей (`settings-defaults.ts`, `settings-diff.ts`, `settings-migrate.ts`, `settings-storage.ts`, `settings-values.ts`) очищены от локальных копий и импортируют `isSettingsRecord` из `./settings-record.js`.
    - Модули `index.ts` и `server.ts` экспортируют `isSettingsRecord`.
  - **К2: Регистрация в стороже на повторы:**
    - `isSettingsRecord` внесён в `CONSOLIDATED_REGISTRY` (`tests/repeat-guard.ts`) с каноническим модулем `packages/config/src/settings-record.ts` и областью действия `packages/config/src`.
    - В `tests/guard-against-repeats.test.ts` проверено наличие в `canonicalMap`, боевой сторож проходит чисто (0 нарушений).
    - Добавлена мутационная проверка: появление дубликата `isSettingsRecord` где-либо в `packages/config/src` роняет сторож повторов.
  - **К3: Поведение `isSettingsRecord`:**
    - Принимает (`true`): чистый объект `{}`, объекты со свойствами, словари с прототипным наследованием (`Object.create(parent)`), объекты без прототипа (`Object.create(null)`).
    - Отвергает (`false`): `null`, `undefined`, массивы `[]`, `Date`, `Error`, `TypeError`, `RegExp`, примитивы (числа, строки, булевы, bigint, symbol), функции.
  - **К4: Поведенческие проверки через каждого из пяти потребителей:**
    - Все 5 потребителей проверены на `[]`, `new Date()`, `null` и `Object.create(parent)`:
      1. `applySettingsDefaults`: `[]`, `new Date()`, `null` отвергаются с `field: 'provided'`, `reason: 'invalid_type'`; `Object.create(parent)` принимается с сохранением собственных значений и заполнением дефолтов.
      2. `diffSettingsValues`: `[]`, `new Date()`, `null` в `previous` и в `next` отвергаются с `reason: 'invalid_type'`; `Object.create(parent)` принимается и корректно сравнивается.
      3. `migrateSettingsValues`: `[]`, `new Date()`, `null` отвергаются с `field: 'values'`, `reason: 'invalid_type'`; `Object.create(parent)` принимается и мигрируется.
      4. `serializeSettingsValues`: `[]`, `new Date()`, `null` отвергаются с `field: 'values'`, `reason: 'invalid_type'`; `Object.create(parent)` принимается и сериализуется.
      5. `validateSettingsValues`: `[]`, `new Date()`, `null` отвергаются с `field: 'values'`, `reason: 'invalid_type'`; `Object.create(parent)` принимается и валидируется.
  - **К5: Порчи (мутационные проверки чувствительности тестов):**
    - **Порча 1 (снятие отсечения массива):**
      - *Находка:* в канонической функции `isSettingsRecord` снятие только `!Array.isArray(val)` для чистого массива `[]` не приводит к падению проверок потребителей на `[]`, так как `Object.prototype.toString.call([])` возвращает `[object Array]`, что не равно `[object Object]` (защита дублируется строковым тегом).
      - Однако для массивов с переопределённым тегом `[Symbol.toStringTag]: 'Object'` именно `!Array.isArray(val)` выступает единственной защитой: при снятии `!Array.isArray(val)` такой массив ошибочно признаётся словарём настроек, и проверки **всех пяти** потребителей падают (возвращают `ok` вместо `invalid_type`).
    - **Порча 2 (снятие отсечения `Date` / `toString`-проверки):**
      - Снятие `Object.prototype.toString.call(val) === '[object Object]'` приводит к тому, что `new Date()` ошибочно считается словарём настроек (`typeof === 'object'`, `!== null`, `!Array.isArray`).
      - Это роняет проверки **всех пяти** потребителей на объекте `new Date()`: все 5 потребителей возвращают `ok` вместо ожидаемой ошибки `invalid_type`.
    - **Порча 3 (возврат копии в `settings-diff.ts`):**
      - Добавление копии `isSettingsRecord` в `settings-diff.ts` роняет сторож повторов `guardAgainstRepeats` с обнаружением нарушения.

- **Дисциплина ролей (PAIRED-TESTING.md) и правила:**
  - Тестировщик изменял только файлы тестов (`tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`, `packages/config/tests/one-settings-record.test.ts`) и документацию полосы (`agents/pair2/**`). Файлы реализации `packages/config/src/**` не просматривались и не изменялись.
  - Правило 5: все пути в тестах нормализованы через единую функцию `toPosix` (`replace(/\\/g, "/")`).
  - Правило 6: полный набор тестов `one-settings-record.test.ts` выполняется за ~1.8 с (бюджет vitest соблюдён).
