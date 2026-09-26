# FND-CFG-45 — `hasOwn` в настройках: штатный `Object.hasOwn` вместо шести копий

Полоса: pair2 (packages/config). Ветка: `pair2/native-hasown`.

## Что не так

Шесть файлов настроек держат свою одинаковую `hasOwn` (тело совпадает до символа —
`Object.prototype.hasOwnProperty.call(obj, prop)`):

- `packages/config/src/settings-defaults.ts:10`
- `packages/config/src/settings-diff.ts:16`
- `packages/config/src/settings-migrate.ts:27`
- `packages/config/src/settings-schema.ts:61`
- `packages/config/src/settings-storage.ts:7`
- `packages/config/src/settings-values.ts:9`

В языке для этого есть штатный `Object.hasOwn`; пакет базы уже переведён на него (FND-DB-1).

## Что сделать

Кодер (`src/**`):

1. Удалить все шесть `hasOwn`, вызовы заменить на `Object.hasOwn(obj, prop)`.
2. `compareKeys` в этих же файлах в задачу **не** входит — не трогай.
3. Поведение не меняется.

Тестировщик (`tests/**`):

1. Проверка, что в `packages/config/src` нет ни одного определения `hasOwn`. Так как
   канонического дома у вещи больше нет (это штатная функция), это не запись реестра, а
   отдельная проверка: определение функции `hasOwn` в пакете роняет её с именем файла.
2. Поведенческие проверки через **каждого** из шести потребителей: ключ, унаследованный через
   прототип (`Object.create({ key: ... })`), **не** считается собственным — ровно так, как
   сейчас (для `settings-values`, `settings-storage` и прочих — по их отказам и результатам).
   Ключ `__proto__`/`constructor` в собственных данных обрабатывается как сейчас.
3. Порчи, по строке `Tests` на каждую:
   - в `settings-diff.ts` заменить `Object.hasOwn(a, k)` на `k in a` — падает проверка
     именно этого потребителя; то же для ещё двух файлов на твой выбор (три порчи в трёх
     разных файлах);
   - вернуть определение `hasOwn` в `settings-schema.ts` — падает проверка из п.1.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### 1. Что сделано
- Первым коммитом опубликована поверхность (заглушки `throw new Error('не реализовано')`) в ветку `pair2/native-hasown` и запушена в origin (сигнал тестеру).
- Удалены все 6 локальных определений `function hasOwn(obj: object, prop: string): boolean`:
  - `packages/config/src/settings-defaults.ts`
  - `packages/config/src/settings-diff.ts`
  - `packages/config/src/settings-migrate.ts`
  - `packages/config/src/settings-schema.ts`
  - `packages/config/src/settings-storage.ts`
  - `packages/config/src/settings-values.ts`
- Все вызовы `hasOwn(obj, prop)` во всех 6 файлах заменены на встроенный `Object.hasOwn(obj, prop)`.
- Во всём `packages/config/src` теперь ровно 0 определений функции `hasOwn`.
- Локальная функция `compareKeys` в файлах `settings-defaults.ts`, `settings-diff.ts`, `settings-storage.ts` не модифицировалась (как предписано заданием).
- Поведение не изменилось: семантика `Object.hasOwn(obj, prop)` совпадает с `Object.prototype.hasOwnProperty.call(obj, prop)`, свойства из цепочки прототипов (`Object.create(...)`) не принимаются за собственные, ключи `__proto__`/`constructor` в собственных данных обрабатываются как раньше.
- Пройдена двухмодельная оркестрация: черновик реализации выполнен на Flash (high), доработка и аудит инвариантов/краевых случаев (валидация входных объектов, prototype pollution, поведение при `null`/`undefined`) проведён на Gemini Pro (high). Замечаний нет.
- Файлы тестов `tests/**` не читались и не модифицировались (работа велась строго в `packages/config/src/**`).

### 2. Ветка
`pair2/native-hasown`

### 3. Гейт
- `npm run typecheck` (`tsc --build`) — 0 ошибок (зелёный).
- `npm run lint` (`eslint .`) — 0 ошибок (зелёный).
- `npx vitest run packages/config` — 50 test files passed (50), 2942 tests passed, 0 failures (зелёный).
- `npm run build` (`turbo run build`) — 15 пакетов собрано успешно (зелёный).
- `node scripts/check-docs.mjs` — OK (824 Markdown-файла, замечаний нет).
- `node scripts/tasks.mjs validate` — OK (доска согласована, 118 в плане, 55 записей).

### 4. Что спорно
- Спорных моментов нет: нативный `Object.hasOwn` входит в стандарт ECMAScript 2022 (поддерживается платформой без дополнительных полифилов).

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair2/native-hasown`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 342 passed | 1 skipped (343), 14303 passed | 1 skipped (14304), 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15/15 пакетов собраны успешно (код 0).
  - `node scripts/check-docs.mjs` и `node scripts/tasks.mjs validate`: OK (824 файла, доска согласована).

- **Выполнение требований задания и критериев:**
  - **К1: Проверка отсутствия определений `hasOwn` в `packages/config/src`:**
    - Разработан статический AST-анализатор (`findHasOwnDefinitions`), проверяющий все файлы `packages/config/src/**/*.ts` (исключая `.d.ts`).
    - Во всём `packages/config/src` обнаружено ровно 0 определений функции или переменной `hasOwn`.
    - Все 6 целевых файлов (`settings-defaults.ts`, `settings-diff.ts`, `settings-migrate.ts`, `settings-schema.ts`, `settings-storage.ts`, `settings-values.ts`) используют встроенный `Object.hasOwn(...)`, и ни в одном из них нет вызовов `Object.prototype.hasOwnProperty.call`.
    - Добавлены мутационные тесты детектора (проверяют обнаружение функций, стрелочных определений и возврат имени файла).
  - **К2: Поведенческие проверки через каждого из шести потребителей:**
    - Проверены все 6 потребителей (`packages/config/tests/native-hasown.test.ts`):
      1. `settings-defaults.ts` (`applySettingsDefaults`): ключ `app_title` из прототипа (`Object.create(proto)`) не принимается за собственный — применяется дефолт `''`. Собственные свойства переопределяют прототипные. `Object.create(null)` работает чисто. Ключи прототипа игнорируются, а собственные проверяются по схеме.
      2. `settings-diff.ts` (`diffSettingsValues`): ключ `app_title`, присутствующий только в прототипе `next`, при наличии в `previous` фиксируется как удаление (`change: 'removed'`). Ключ из прототипа при пустом `previous` не считается добавленным. `Object.create(null)` и служебные собственные ключи (`constructor`) обрабатываются корректно.
      3. `settings-migrate.ts` (`migrateSettingsValues`): ключ `inherited_key` из прототипа `previousValues` не переносится в `carried`. `Object.create(null)` и собственные ключи мигрируются безопасно.
      4. `settings-schema.ts` (`normalizeSettingsSchema`): схема с полями или группами, чьи свойства (`key`, `label`, `fields`) находятся в цепочке прототипов, отвергается с `ValidationError`. `Object.create(null)` и объекты с переопределённым свойством `hasOwnProperty` нормализуются корректно.
      5. `settings-storage.ts` (`serializeSettingsValues`): свойства из прототипа не попадают в сериализованный JSON (сериализуются исключительно собственные ключи). `Object.create(null)` поддерживается. Ключ `constructor` в прототипе игнорируется, а в собственных данных отвергается с `field: 'constructor', reason: 'unsafe_key'`.
      6. `settings-values.ts` (`validateSettingsValues`): обязательное поле `mandatory_field`, присутствующее только в прототипе, не признаётся собственным — возвращается ошибка валидации `field: 'mandatory_field', reason: 'required'`. Неизвестные свойства прототипа игнорируются. `Object.create(null)` валидируется корректно.
  - **К3: Порчи (мутационные проверки чувствительности тестов, по строке `Tests` на каждую):**
    - **Порча 1 (`settings-diff.ts`):** замена `Object.hasOwn(previous, key)` и `Object.hasOwn(next, key)` на `key in previous` / `key in next`:
      - Падает проверка потребителя `diffSettingsValues` (`ключ в next, унаследованный через прототип, не считается собственным (фиксируется removed)`), так как `key in next` возвращает `true` и удаление свойства маскируется, а также статическая проверка на вызов `Object.hasOwn`.
      - Строка `Tests`:
        `Tests  2 failed | 29 passed (31)`
    - **Порча 2 (`settings-values.ts`):** замена `Object.hasOwn(input, field.key)` на `(field.key in input)`:
      - Падает проверка потребителя `validateSettingsValues` (`обязательное поле из прототипа не принимается за собственное: ошибка валидации`), так как обязательное поле из прототипа ошибочно считается присутствующим и валидация возвращает `Ok` вместо `ValidationError`, а также статическая проверка на `Object.hasOwn`.
      - Строка `Tests`:
        `Tests  2 failed | 29 passed (31)`
    - **Порча 3 (`settings-defaults.ts`):** замена `Object.hasOwn(provided, key)` на `(key in provided)`:
      - Падает проверка потребителя `applySettingsDefaults` (`ключ, унаследованный через прототип, не считается собственным: применяется дефолт`), так как вместо дефолта `''` возвращается унаследованное значение `'Inherited Title'`.
      - Строка `Tests`:
        `Tests  1 failed | 30 passed (31)`
    - **Порча 4 (`settings-schema.ts`):** возврат определения `function hasOwn(obj, prop)` в `settings-schema.ts`:
      - Падает проверка из п.1 (`ни в одном файле packages/config/src нет объявления функции или переменной hasOwn` и `в 6 целевых файлах нет локальных определений hasOwn`) с точным указанием имени файла `settings-schema.ts` и номера строки.
      - Строка `Tests`:
        `Tests  2 failed | 29 passed (31)`

- **Дисциплина ролей (PAIRED-TESTING.md) и правила:**
  - Тестировщик изменял только файлы тестов (`packages/config/tests/native-hasown.test.ts`) и документацию полосы (`agents/pair2/**`). Файлы реализации `packages/config/src/**` не коммитились (временные мутации были проверены и сразу же откачены через `git checkout`).
  - Правило 5: Все пути в тестах нормализуются через единую функцию `normalizePath` с заменой слешей на `/`.
  - Правило 6: Полный набор тестов `native-hasown.test.ts` выполняется за ~3.9 с (бюджет vitest в 20 с соблюдён с большим запасом).
