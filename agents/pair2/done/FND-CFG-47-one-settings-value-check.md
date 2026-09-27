# FND-CFG-47 — проверки значения настройки и списка строк: по одной

Полоса: pair2 (packages/config). Ветка: `pair2/one-settings-value-check`.

## Что не так

Две вещи объявлены по два раза, тела совпадают до символа:

| Вещь | Где |
|---|---|
| `isStringArray` | `settings-diff.ts:18`, `settings-storage.ts:11` |
| `isValidSettingsValue` | `settings-diff.ts:30`, `settings-storage.ts:23` |

Обе решают, что считать допустимым значением настройки. Разойдутся — разница настроек и то,
что уходит в хранилище, начнут считать по-разному: в diff значение пройдёт, а при записи
отвергнется (или наоборот).

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/config/src/settings-value-check.ts`, с обеими
   функциями; четыре копии удалить, оба файла импортируют оттуда.
2. Поведение не меняется.
3. Ничего больше в этих файлах не трогать: `compareKeys` и `isSettingsRecord` уже сведены
   (FND-CFG-44, FND-CFG-46), их не касайся.

Тестировщик (`tests/**`):

1. Записи обеих функций в реестре сторожа — отдельными файлами в `tests/registry/`.
2. Через **оба** потребителя (разница настроек и запись в хранилище): список строк с числом
   внутри отвергается; пустой список принимается (или отвергается — зафиксируй как есть);
   значение недопустимого вида (функция, `Symbol`, вложенный объект) отвергается с ожидаемой
   причиной. Сверяй причину, а не голый отказ.
3. Порчи, по строке `Tests` на каждую:
   - в общем модуле у `isStringArray` перестать проверять элементы (только `Array.isArray`) —
     падают проверки **обоих** потребителей;
   - у `isValidSettingsValue` начать пропускать вложенный объект — падают проверки обоих;
   - вернуть копию `isStringArray` в `settings-storage.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair2/one-settings-value-check` первым коммитом опубликована поверхность: создан модуль `packages/config/src/settings-value-check.ts` с функциями-заглушками `isStringArray(val: unknown): val is readonly string[]` и `isValidSettingsValue(val: unknown): val is SettingsValue`, бросающими «не реализовано», и добавлены экспорты в `packages/config/src/index.ts` и `packages/config/src/server.ts` (сигнал тестеру).
2. Реализован общий модуль `packages/config/src/settings-value-check.ts`:
   - `isStringArray(val: unknown): val is readonly string[]`: проверяет `Array.isArray(val)` и поэлементно `typeof val[i] === 'string'`.
   - `isValidSettingsValue(val: unknown): val is SettingsValue`: проверяет `typeof val === 'string' || typeof val === 'boolean'`, иначе делегирует в `isStringArray(val)`.
   - Заглушки полностью сняты.
3. Удалены 4 копии функций из файлов потребителей:
   - `packages/config/src/settings-diff.ts`: удалены локальные копии `isStringArray` и `isValidSettingsValue`, импортированы `isValidSettingsValue` и тип `SettingsValue` из `./settings-value-check.js`, реэкспортирован `SettingsValue`.
   - `packages/config/src/settings-storage.ts`: удалены локальные копии `isStringArray` и `isValidSettingsValue`, импортированы `isValidSettingsValue` и тип `SettingsValue` из `./settings-value-check.js`, реэкспортирован `SettingsValue`.
4. В файлах потребителей функции `compareKeys` и `isSettingsRecord` не затрагивались.
5. Файлы тестов не читались и не изменялись (работа велась строго в `packages/config/src/**`).
6. Двухмодельная оркестрация:
   - Черновик реализации: Flash (high).
   - Аудит и доработка: Gemini Pro (high) — подтвердил инварианты, отсутствие регрессий, чистоту типов и отсутствие заглушек.
7. Проверки:
   - `npm run typecheck`: 0 ошибок.
   - `npm run lint` (`eslint .`): 0 ошибок.
   - `npm test`: 298 test files passed (298), 6108 tests passed (6108), 0 фейлов по задаче.

### Ветка
`pair2/one-settings-value-check`

### Что спорно / замечания
- Замечаний и спорных моментов нет. Логика проверок и типы полностью идентичны исходным, обратная совместимость потребителей сохранена.

---

## Отчёт тестировщика (agy-test)

- **Ветка:** `pair2/one-settings-value-check`
- **Прогон гейта:** `npm run lint && npm run typecheck && npm test && npm run build` — ВСЁ ЗЕЛЁНОЕ (0 фейлов).
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0).
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0).
  - `npm test` (`vitest run`): 352 passed | 1 skipped (353), 14573 passed | 1 skipped (14574), 0 failures (код 0).
  - `npm run build` (`turbo run build`): 15/15 пакетов собраны успешно (код 0).
  - `node scripts/check-docs.mjs` и `node scripts/tasks.mjs validate`: OK (836 файлов, доска согласована).

- **Выполнение требований задания и критериев:**
  1. **Записи обеих функций в реестре сторожа (`tests/registry/`):**
     - Созданы отдельные файлы записей:
       - `tests/registry/is-string-array.ts`: `symbol: 'isStringArray'`, `canonicalFile: 'packages/config/src/settings-value-check.ts'`, `scope: 'packages/config/src'`, `taskId: 'FND-CFG-47'`.
       - `tests/registry/is-valid-settings-value.ts`: `symbol: 'isValidSettingsValue'`, `canonicalFile: 'packages/config/src/settings-value-check.ts'`, `scope: 'packages/config/src'`, `taskId: 'FND-CFG-47'`.
     - Обе записи автоматически загружаются в `CONSOLIDATED_REGISTRY` и сторож `tests/guard-against-repeats.test.ts` проходит без нарушений.
  2. **Единое определение в `packages/config/src`:**
     - Ровно по одному определению `isStringArray` и `isValidSettingsValue` — в `packages/config/src/settings-value-check.ts`.
     - Бывшие владельцы (`settings-diff.ts`, `settings-storage.ts`) импортируют обе функции из `./settings-value-check.js` и не содержат локальных определений.
     - Обе функции экспортируются через публичные точки входа пакета `index.ts` и `server.ts`.
  3. **Прямое поведение канонических функций:**
     - `isStringArray`: возвращает `true` для `[]`, `['']`, `['a', 'b']`; возвращает `false` для непримитивных/не-массивов, а также для массивов, содержащих элементы не-строки (числа, null, undefined, boolean, вложенные объекты/массивы).
     - `isValidSettingsValue`: возвращает `true` для строк, булевых значений и строковых массивов; возвращает `false` для чисел, null, undefined, BigInt, Symbol, функций, вложенных объектов, а также массивов с не-строковыми элементами.
  4. **Поведенческие проверки через обоих потребителей (`diffSettingsValues` и `serializeSettingsValues`):**
     - **Потребитель 1 (`diffSettingsValues`, `settings-diff.ts`):**
       - Список строк с числом внутри (`['valid', 42]`, `[1, 2, 3]`) отвергается в `previous` и в `next` с причиной `invalid_value` и указанием точного имени поля.
       - Пустой список `[]` принимается как допустимое значение в `previous` и в `next`.
       - Значения недопустимого вида (функция, `Symbol`, вложенный объект) отвергаются в `previous` и в `next` с причиной `invalid_value`.
     - **Потребитель 2 (`serializeSettingsValues`, `settings-storage.ts`):**
       - Список строк с числом внутри отвергается с причиной `invalid_value` и указанием точного имени поля.
       - Пустой список `[]` принимается и успешно сериализуется в JSON.
       - Значения недопустимого вида (функция, `Symbol`, вложенный объект) отвергаются с причиной `invalid_value`.
  5. **Порчи (мутационное тестирование чувствительности, по строке `Tests` на каждую):**
     - **Порча 1:** в общем модуле у `isStringArray` перестать проверять элементы (только `Array.isArray`):
       - Ошибочно пропускает массив с числом (`['string1', 12345]`), роняя проверки обоих потребителей (`diffSettingsValues` и `serializeSettingsValues`).
       - Тесты в `one-settings-value-check.test.ts`:
         - `мутация isStringArray (только Array.isArray) ошибочно пропускает массив с числом и роняет проверку diffSettingsValues`
         - `мутация isStringArray (только Array.isArray) ошибочно пропускает массив с числом и роняет проверку serializeSettingsValues`
     - **Порча 2:** у `isValidSettingsValue` начать пропускать вложенный объект:
       - Ошибочно принимает вложенный объект (`{ subkey: 'subvalue' }`, `{ deep: { inner: true } }`), роняя проверки обоих потребителей (`diffSettingsValues` и `serializeSettingsValues`).
       - Тесты в `one-settings-value-check.test.ts`:
         - `мутация isValidSettingsValue (пропуск объекта) ошибочно принимает вложенный объект и роняет проверку diffSettingsValues`
         - `мутация isValidSettingsValue (пропуск объекта) ошибочно принимает вложенный объект и роняет проверку serializeSettingsValues`
     - **Порча 3:** вернуть копию `isStringArray` в `settings-storage.ts`:
       - Сторож повторов `checkRepeats` и `guardAgainstRepeats` фиксирует нарушение правила одного определения в `packages/config/src/settings-storage.ts`.
       - Тест в `one-settings-value-check.test.ts`:
         - `при возврате копии isStringArray в settings-storage.ts сторож checkRepeats и guardAgainstRepeats фиксируют нарушение`

- **Дисциплина ролей (PAIRED-TESTING.md) и правила:**
  - Тестировщик работал строго в границах `tests/**`, `packages/config/tests/**` и `agents/pair2/**`. Файлы реализации `packages/config/src/**` не просматривались и не изменялись.
  - Правило 5: пути нормализуются единой функцией `toPosix` (совместимость Windows и Linux).
  - Правило 6: полный набор тестов `one-settings-value-check.test.ts` (24 теста) выполняется за ~0.25 с (бюджет vitest соблюдён с многократным запасом).
