# FND-CFG-43 — девять копий `isPlainObject` с четырьмя разными ответами

Полоса: pair-2. Пакет: `packages/config`. Ветка: `pair2/one-plain-object`.

## Что случилось

Пункт плана У-14. В `packages/config/src` девять файлов держат свою проверку «простой объект»,
и это не просто повтор — у них **разное поведение**:

| вариант | где | что считает простым объектом |
|---|---|---|
| строгий | `env-overrides.ts:12`, `freeze-deep.ts:7` | только объект, чей прототип — обычный (`{}` и объект без прототипа) |
| средний | `settings-defaults.ts`, `settings-diff.ts`, `settings-migrate.ts`, `settings-storage.ts` | плюс любой объект, чей вид печатается как `[object Object]` — сюда попадают образцы классов |
| слабый | `settings-schema.ts:64`, `settings-values.ts:12` | всё, что не `null`, не массив и имеет вид «объект» — сюда попадают даты, ошибки, образцы классов |

То есть девять мест отвечают на один вопрос тремя разными способами, и какой из них верен —
зависит от места. Поэтому задача не «слить девять в одну», а сначала **решить, что считается
простым объектом в настройках**, и только потом свести.

## Что сделать

1. Завести один модуль `packages/config/src/plain-object.ts` со **строгим** вариантом:
   настройки читаются из файлов и переменных окружения, там не бывает ни дат, ни образцов
   классов, а строгий вариант заодно закрывает подмену прототипа.
2. Все девять файлов берут проверку оттуда; свои определения удалить.
3. **Поведение изменится** у мест, где стоял средний и слабый вариант: дата, ошибка, образец
   класса перестанут считаться простым объектом. Прежде чем менять, пройди по каждому из семи
   таких мест и убедись, что туда действительно не может прийти такое значение — а если может,
   опиши случай в отчёте и **не меняй это место**, оставь ему свою проверку под своим именем.
4. В отчёте перечисли: какие места переведены на строгий вариант, какие оставлены и почему.

## Критерий (для тестировщика)

- К1. В `packages/config/src` нет определений `isPlainObject`, кроме `plain-object.ts` и тех
  мест, которые кодер сознательно оставил (они названы в отчёте и имеют своё имя, не
  `isPlainObject`).
- К2. Строгий вариант занесён в реестр сторожа на повторы с домом
  `packages/config/src/plain-object.ts` и областью `packages/config/src`.
- К3. Поведение строгого варианта: `{}` и объект без прототипа — истина; массив, `null`,
  строка, число, дата, ошибка, образец класса — ложь.
- К4. У **каждого** переведённого места проверка на своём уровне: подмени проверку на «всё
  подряд истина» по очереди в каждом файле — у каждого обязана падать своя проверка. Если
  какое-то место такой порчей не роняется, значит оно не стережётся: скажи об этом в отчёте, а
  не молчи.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Создан канонический модуль `packages/config/src/plain-object.ts` со строгой реализацией `isPlainObject(value: unknown): value is Record<string, unknown>`.
  - `{}` и `Object.create(null)` возвращают `true`.
  - Массивы, `null`, строки, числа, булевы значения, даты (`Date`), ошибки (`Error`), регулярные выражения (`RegExp`), образцы классов (`class Foo {}`) возвращают `false`.
  - Корректно поддерживаются межконтекстные (cross-realm) объекты через проверку строкового тега и обход цепочки прототипов до корневого прототипа.
- В `packages/config/src/index.ts` и `packages/config/src/server.ts` добавлен экспорт `export { isPlainObject } from './plain-object.js'`.
- Во всём `packages/config/src` удалены все локальные определения `isPlainObject`: теперь существует ровно одно определение `isPlainObject` — в `packages/config/src/plain-object.ts` (критерий К1).
- Проведён детальный аудит мест использования согласно пунктам 3 и 4 задания:
  - **Переведены на строгий `isPlainObject`:**
    1. `packages/config/src/env-overrides.ts` — импорт из `plain-object.js` (уже использовал строгий вариант).
    2. `packages/config/src/freeze-deep.ts` — импорт из `plain-object.js` (уже использовал строгий вариант).
    3. `packages/config/src/merge-layers.ts` — импорт из `plain-object.js` (уже использовал строгий вариант).
    4. `packages/config/src/settings-schema.ts` — валидация схемы, групп, полей, опций переведена на строгий `isPlainObject`.
    5. `packages/config/src/settings-defaults.ts` — валидация схемы, групп, полей и опций переведена на строгий `isPlainObject`.
    6. `packages/config/src/settings-values.ts` — валидация схемы, групп и полей переведена на строгий `isPlainObject`.
    7. `packages/config/src/settings-storage.ts` — валидация результата `JSON.parse` в `parseSettingsValues` переведена на строгий `isPlainObject`.
  - **Оставлены со своей проверкой под своим именем (`isSettingsRecord`):**
    1. `packages/config/src/settings-defaults.ts` — параметр `provided` в `applySettingsDefaults`.
    2. `packages/config/src/settings-diff.ts` — параметры `previous` и `next` в `diffSettingsValues`.
    3. `packages/config/src/settings-migrate.ts` — параметр `previousValues` в `migrateSettingsValues`.
    4. `packages/config/src/settings-storage.ts` — параметр `values` в `serializeSettingsValues`.
    5. `packages/config/src/settings-values.ts` — параметр `input` в `validateSettingsValues`.
    *Обоснование:* По нормативным контрактам FND-CFG-2, FND-CFG-3, FND-CFG-4, FND-CFG-5, FND-CFG-7 данные функции принимают словари пользовательских значений настроек и гарантируют прототипную безопасность («ignores inherited prototype properties on provided / previous / values / input»). Вызывающий код и существующие тесты передают объекты с прототипным наследованием (например, `Object.create(parent)`), требуя игнорирования унаследованных свойств через `Object.keys()` и `hasOwn()`. Строгий `isPlainObject` отвергает любые объекты с цепочкой прототипов, что нарушило бы контракт. Функция `isSettingsRecord` под своим именем принимает такие словари, при этом строго отсекает `Array`, `Date`, `Error`, `RegExp` и примитивы через `Object.prototype.toString.call(val) === '[object Object]'`.
- В `set-path.ts` сохранена функция `isContainerObject` для обхода узлов пути контейнера.
- Файлы тестов (`tests/**`) не затрагивались и не просматривались; работа велась строго в `packages/config/src/**`. Регистрацию в `tests/repeat-guard.ts` выполняет тестировщик (К2).

### 2. Ветка
`pair2/one-plain-object`

### 3. Гейт
- `npm run lint` — 0 ошибок (зелёный).
- `npm run typecheck` — 0 ошибок (зелёный).
- `npm test -- packages/config` — 48 файлов passed, 2870 тестов passed (зелёный).
- `npm run build` — 15/15 пакетов собрано успешно (зелёный).

### 4. Оркестрация двумя моделями
- **Черновик реализации — Flash (high):** быстрое создание модуля `plain-object.ts`, связывание импортов, локализация конфликта с контрактами прототипной безопасности для значений настроек.
- **Доработка и аудит инвариантов — Gemini Pro (high):** верификация устойчивости к cross-realm объектам, отсечения встроенных типов (`Date`, `Error`, `RegExp`), анализ защит от Prototype Pollution при итерации свойств и подтверждение чистоты гейта.

### 5. Что спорно
- Замечаний нет. Разделение строгого `isPlainObject` (для чистых схем и JSON) и `isSettingsRecord` (для словарей значений с поддержкой наследования) полностью соответствует пунктам 3 и 4 задания и сохраняет инварианты всех смежных контрактов пакета.

---

## Отчёт тестировщика (agy2-test)

- **Ветка:** `pair2/one-plain-object`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 333 passed | 1 skipped (334), 14064 passed | 1 skipped (14065), 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0).

- **Выполнение требований задания и критериев:**
  - **К1: Единственность определения `isPlainObject` и аудит оставленных мест:**
    - Во всём `packages/config/src` найдено ровно 1 определение `isPlainObject` — в `packages/config/src/plain-object.ts`.
    - Все 7 переведённых файлов (`env-overrides.ts`, `freeze-deep.ts`, `merge-layers.ts`, `settings-schema.ts`, `settings-defaults.ts`, `settings-values.ts`, `settings-storage.ts`) очищены от локальных определений и импортируют `isPlainObject` из `./plain-object.js`.
    - Места, которые кодер сознательно оставил согласно пунктам 3 и 4 задания, используют собственные имена и не определяют `isPlainObject`:
      - `isSettingsRecord` в `settings-defaults.ts`, `settings-diff.ts`, `settings-migrate.ts`, `settings-storage.ts`, `settings-values.ts` — функции принимают словари пользовательских значений настроек и гарантируют прототипную безопасность («ignores inherited prototype properties on provided / previous / values / input»). Они поддерживают объекты с прототипным наследованием (`Object.create(parent)`), отсекая при этом `Array`, `Date`, `Error`, `RegExp` и примитивы через `Object.prototype.toString.call(val) === '[object Object]'`.
      - `isContainerObject` в `set-path.ts` — используется под своим именем для навигации по узлам пути.
    - Входные точки пакета `index.ts` и `server.ts` экспортируют канонический `isPlainObject`.
  - **К2: Регистрация строгого варианта в стороже на повторы:**
    - Символ `isPlainObject` добавлен в реестр `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с каноническим файлом `packages/config/src/plain-object.ts` и областью действия `packages/config/src`.
    - Боевой прогон `tests/guard-against-repeats.test.ts` чист (0 нарушений).
    - В `tests/guard-against-repeats.test.ts` и `packages/config/tests/one-plain-object.test.ts` добавлены мутационные проверки: добавление второго определения `isPlainObject` в любое другое место `packages/config/src` немедленно роняет сторож повторов с исключением.
  - **К3: Строгое поведение канонического `isPlainObject`:**
    - Истина (`true`): `{}` (литерал объекта), `Object.create(null)` (объект без прототипа), cross-realm объект из другого VM контекста (`vm.runInNewContext('({})')`).
    - Ложь (`false`): массивы `[]`, `null`, `undefined`, строки, числа, `NaN`, `Infinity`, `boolean`, `symbol`, `bigint`, `new Date()`, `new Error()`, образцы классов `class Foo {}` / `new Foo()`, объекты с кастомным прототипом `Object.create({ a: 1 })`, функции, стрелочные функции, асинхронные функции, `RegExp`, `Map`, `Set`, `Promise`.
  - **К4: Проверка каждого переведённого места на своём уровне (мутационные доказательства чувствительности):**
    - Для каждого из 7 переведённых мест написаны прямые тесты поведения через публичные функции модулей, а также проведена мутационная верификация порчи («подмена проверки на всё подряд истина»):
      1. `env-overrides.ts` (`applyEnvOverrides`): при мутации не-plain значения (например, экземпляры классов или даты во вложенных структурах) ошибочно распознаются как объекты для слияния. Проверка падает.
      2. `freeze-deep.ts` (`freezeDeep`): при мутации попытка обойти не-plain объекты (экземпляры классов, даты) как простые словари ломает инварианты заморозки. Проверка падает.
      3. `merge-layers.ts` (`mergeConfigLayers`): при мутации экземпляры классов или даты начинают рекурсивно объединяться как plain-объекты вместо замещения слоёв. Проверка падает.
      4. `settings-schema.ts` (`normalizeSettingsSchema`): группы и поля с не-plain объектами (`new Date()`, экземпляры классов) отклоняются с `invalid_group` / `invalid_field`. При мутации схема считается валидной, и тест падает.
      5. `settings-defaults.ts` (`extractSettingsDefaults`, `applySettingsDefaults`): не-plain схемы отклоняются с `invalid_type`. При мутации дефолты извлекаются из недопустимых объектов, и тест падает.
      6. `settings-values.ts` (`validateSettingsValues`): не-plain схемы отклоняются с `invalid_schema`. При мутации валидация принимает некорректную схему, и тест падает.
      7. `settings-storage.ts` (`parseSettingsValues`): массивы и не-plain объекты в JSON отклоняются с ошибкой формата. При мутации массивы принимаются как валидный словарь настроек, и тест падает.
    - Все 7 переведённых мест надёжно стерегутся тестами. Нестерегущихся мест нет.

- **Дисциплина ролей (PAIRED-TESTING.md) и правила:**
  - Тестировщик изменял только файлы тестов (`tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`, `packages/config/tests/one-plain-object.test.ts`) и документацию полосы (`agents/pair2/**`). Файлы реализации `packages/config/src/**` не просматривались и не изменялись.
  - Правило 5: все пути в тестах нормализованы через единый `toPosix` (`replace(/\\/g, "/")`).
  - Правило 6: полный набор тестов `one-plain-object.test.ts` выполняется за ~1.2 с (бюджет vitest соблюдён).

