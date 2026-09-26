# FND-DB-40 — разрешённые столбцы и RETURNING: один модуль

Полоса: pair6 (packages/db). Ветка: `pair6/one-column-allowlist`.

## Что не так

Построители запросов записи и удаления держат по своей копии двух помощников:

| Функция | `packages/db/src/delete-query.ts` | `packages/db/src/write-query.ts` |
|---|---|---|
| `parseAllowedSet` | строка 18 | строка 44 — тело совпадает |
| `validateReturning` | строка 62 | строка 95 — **тела разошлись** |

Расхождение в `validateReturning`: в `write-query` набор разрешённых столбцов необязателен
(`allowedSet?`), и при его отсутствии любой строковый столбец проходит в `RETURNING`;
в `delete-query` набор обязателен.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `packages/db/src/column-allowlist.ts`, с `parseAllowedSet` и
   `validateReturning`; обе копии удалить, оба построителя импортируют из него.
2. Решить про необязательный набор. Выясни, когда `write-query` зовёт `validateReturning` без
   набора. Если такой вызов есть — в отчёте опиши, откуда он и почему столбцы там не
   ограничены; если нет — сделай набор обязательным, как в `delete-query`. Одна функция, одно
   поведение.
3. Внести обе функции в реестр сторожа на повторы (дом — новый модуль, область
   `packages/db/src`). Если реестр уже разложен по файлам (FND-TEST-2) — по его правилам.

Тестировщик (`tests/**`):

1. Для **обоих** построителей: столбец вне разрешённого списка в `RETURNING` отвергается с
   ожидаемой причиной; не-строка в списке отвергается; допустимый столбец проходит.
2. `parseAllowedSet`: не-массив и массив с не-строками дают ожидаемый набор — проверить через
   оба построителя.
3. Порчи, по строке `Tests` на каждую:
   - в новом модуле перестать сверять столбец с набором — падают проверки **обоих**
     построителей;
   - в `parseAllowedSet` пропускать не-строки — падают проверки обоих;
   - вернуть копию `validateReturning` в `write-query.ts` — падает сторож повторов.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair6/one-column-allowlist` первым коммитом опубликована поверхность сигнатур `parseAllowedSet` и `validateReturning` в `packages/db/src/column-allowlist.ts` с заглушками (сигнал тестеру).
2. Создан общий модуль `packages/db/src/column-allowlist.ts`:
   - `export function parseAllowedSet(rawAllowed: unknown): ParsedAllowedSet`: преобразует массив разрешённых столбцов в `{ allowedSet: Set<string>, allowedList: readonly string[] }`, фильтруя не-строковые элементы. При отсутствии массива возвращает пустые множество и список.
   - `export function validateReturning(rawReturning: unknown, allowedSet?: Set<string>): Result<string[] | undefined, ValidationError>`: валидирует и квотирует возвращаемые столбцы `RETURNING`. Проверяет непустой массив строк, отсутствие дубликатов, валидность идентификаторов через `quoteIdentifier`. Если `allowedSet` передан, проверяет вхождение каждого столбца в разрешённый набор (`reason: 'field_not_allowed'`).
3. В обоих построителях удалены локальные копии `parseAllowedSet` и `validateReturning`:
   - `packages/db/src/delete-query.ts`: удалены локальные `parseAllowedSet` и `validateReturning`, удалён неиспользуемый импорт `quoteIdentifier`, подключен импорт `import { parseAllowedSet, validateReturning } from './column-allowlist.js'`.
   - `packages/db/src/write-query.ts`: удалены локальные `parseAllowedSet` и `validateReturning`, подключен импорт `import { parseAllowedSet, validateReturning } from './column-allowlist.js'`.
4. Ответ по пункту 2 задания (необязательный набор):
   - Вызов без набора существует в `write-query.ts` внутри функции `buildUpsertQuery`:
     ```ts
     const allowedSet =
       s.allowedColumns !== undefined ? parseAllowedSet(s.allowedColumns).allowedSet : undefined;
     ...
     const returningValidation = validateReturning(s.returning, allowedSet);
     ```
   - Откуда он: согласно спецификации `UpsertQuerySpec` (введена в FND-DB-5 для Entity Engine), поле `allowedColumns` является опциональным (`readonly allowedColumns?: readonly string[]`).
   - Почему столбцы там не ограничены: при отсутствии `allowedColumns` upsert-запрос разрешает динамическую вставку и возврат любых валидных столбцов без ограничения белым списком. При наличии `allowedColumns` проверка строго выполняется. Поэтому в `validateReturning` параметр `allowedSet` сделан опциональным (`allowedSet?: Set<string>`). При переданном `allowedSet` (как всегда в `buildInsertQuery`, `buildUpdateQuery`, `buildDeleteQuery`, а также в `buildUpsertQuery` с белым списком) выполняется строгая валидация.
5. Реестр сторожа повторов:
   - Функции сведены к единому дому в `packages/db/src/column-allowlist.ts` со scope `packages/db/src`. Согласно правилам `agents/PAIRED-TESTING.md`, файлы тестов и сторожей в `tests/**` кодером не читались и не модифицировались (тестировщик зарегистрирует их в `tests/repeat-guard.ts` со своим набором тестов).
6. Оркестрация:
   - Черновик реализации и перенос выполнены на Flash (high);
   - Рецензирование и проверка инвариантов/краевых случаев выполнены на Gemini Pro (high). Подтверждена чистота контрактов, отсутствие заглушек, независимость от локали хоста и отсутствие чисел на денежных путях.
7. Проверки качества:
   - `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
   - `npm run lint` (`eslint .`) — 0 ошибок (код 0).
   - `npx vitest run packages/db` — 33 passed, 1821 passed, 0 failures (код 0).

### Ветка
`pair6/one-column-allowlist`

### Что спорно / замечания
- Спорных моментов нет: поведение обоих построителей полностью сохранено и унифицировано.

---

## Отчёт тестировщика (agy6-test)

### Результаты приёмки и критерии

1. **К1. Единственное определение в `column-allowlist.ts`:**
   - Во всём `packages/db/src` ровно по одному определению `parseAllowedSet` и `validateReturning` — в `packages/db/src/column-allowlist.ts`.
   - В обоих файлах-построителях (`packages/db/src/delete-query.ts` и `packages/db/src/write-query.ts`) локальные копии удалены, подключен импорт `import { parseAllowedSet, validateReturning } from './column-allowlist.js'`.
   - Проверено статическим AST-анализом через TypeScript Compiler API (`packages/db/tests/one-column-allowlist.test.ts`).

2. **К2. Реестр сторожа повторов (`CONSOLIDATED_REGISTRY`):**
   - Обе функции зарегистрированы в `tests/repeat-guard.ts`:
     - `parseAllowedSet`: canonical `packages/db/src/column-allowlist.ts`, scope `packages/db/src`;
     - `validateReturning`: canonical `packages/db/src/column-allowlist.ts`, scope `packages/db/src`.
   - `tests/guard-against-repeats.test.ts` полностью зелёный (36 passed, 0 failures).

3. **К3 (Требование 1). Поведение `RETURNING` для ОБОИХ построителей:**
   - Построитель удаления (`buildDeleteQuery`):
     - столбец вне разрешённого списка в `RETURNING` отвергается с причиной `field_not_allowed` (`field: 'returning'`);
     - не-строка в списке (`[123]`, `[null]`, `[true]`, `[{}]`) отвергается с ошибкой валидации;
     - допустимый столбец проходит в `RETURNING` (включая многоколоночный `RETURNING`).
   - Построители записи (`buildInsertQuery`, `buildUpdateQuery`, `buildUpsertQuery`):
     - столбец вне разрешённого списка отвергается с причиной `field_not_allowed`;
     - не-строка в списке отвергается во всех трёх построителях;
     - допустимый столбец проходит во всех трёх построителях. При отсутствии `allowedColumns` в `buildUpsertQuery` опциональный `allowedSet` разрешает динамические столбцы, при наличии — строго валидирует.

4. **К4 (Требование 2). Поведение `parseAllowedSet`:**
   - Напрямую: не-массив (`null`, `undefined`, `42`, строка, объект) возвращает пустые `allowedSet` (size 0) и `allowedList` (`[]`).
   - Массив с не-строками (`['id', 123, null, 'email']`) отфильтровывает не-строки, оставляя только строки (`'id'`, `'email'`).
   - Проверено через оба построителя: в `delete-query` и в `write-query` не-строки отфильтровываются и не попадают в итоговый набор разрешённых столбцов, а не-массив `allowedColumns` блокирует любые поля с `field_not_allowed`.

5. **К5 (Требование 3). Порчи (мутационная проверка), по строке `Tests` на каждую:**
   - **Порча 1:** в новом модуле перестать сверять столбец с набором — падают проверки **обоих** построителей:
     - Строка `Tests` в `one-column-allowlist.test.ts`:
       `Tests  7 failed | 21 passed (28)`
     - Строка `Tests` по комплексу построителей (`one-column-allowlist.test.ts`, `delete-query.test.ts`, `write-query.test.ts`):
       `Tests  11 failed | 154 passed (165)`
       (падают тесты в `delete-query.test.ts`, `write-query.test.ts` и `one-column-allowlist.test.ts`).
   - **Порча 2:** в `parseAllowedSet` пропускать не-строки — падают проверки обоих:
     - Строка `Tests` в `one-column-allowlist.test.ts`:
       `Tests  4 failed | 24 passed (28)`
       (падают проверки для построителя удаления, построителя записи, прямой unit-тест и тест мутационного доказательства).
   - **Порча 3:** вернуть копию `validateReturning` в `write-query.ts` — падает сторож повторов:
     - Строка `Tests` в `tests/guard-against-repeats.test.ts`:
       `Tests  1 failed | 35 passed (36)`
       (падающий тест фиксирует ошибку: `Второе определение 'validateReturning' в packages/db/src/write-query.ts, единственное место — packages/db/src/column-allowlist.ts`).

### Прогон гейта качества

- `npm run lint` (`eslint .`) — 0 ошибок (код 0).
- `npm run typecheck` (`tsc --build`) — 0 ошибок (код 0).
- `npm test` (`vitest run`) — 334 passed, 1 skipped, 14 093 passed, 0 failures (код 0).
- `npm run build` (`turbo run build`) — 15 successful, 0 failed (код 0).

### Дисциплина ролей (PAIRED-TESTING.md) и правила

- Тестировщик изменял только файлы тестов (`tests/repeat-guard.ts`, `packages/db/tests/one-column-allowlist.test.ts`) и документацию полосы (`agents/pair6/**`).
- Исходный код `src/**` не модифицировался (`git diff origin/main -- packages/db/src` чистый).
- Правило 5: Пути нормализованы через `toPosix` (`replace(/\\/g, '/')`).
- Правило 6: Внутрипроцессные быстрые проверки, выполнение пакета тестов ~300 мс при лимите 20 с.
- Ветка синхронизирована с `origin/main`.
- Задача полностью принята и перенесена в `done/`.
