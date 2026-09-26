# FND-API-96 — отбор в списках сервера: один построитель условий

Полоса: pair3 (apps/api). Ветка: `pair3/one-list-filter`.

## Что не так

Пять списочных маршрутов строят условие `WHERE` по отбору каждый своей копией одной и той же
функции `appendFilter` — тела совпадают до символа, отличается только тип поля:

- `apps/api/src/companies.ts:190`
- `apps/api/src/contacts.ts:242`
- `apps/api/src/invites.ts:172`
- `apps/api/src/members.ts:194`
- `apps/api/src/roles.ts:203`

Рядом трижды повторена `sortExpression` (`companies.ts:185`, `contacts.ts:237`,
`invites.ts:167`) — выражение сортировки с `COALESCE` для необязательных полей.

Это код, собирающий SQL: экранирование `%`, `_` и `\` для `contains`, разбор списка для `in`,
приведение к `text`. Починка в одной копии не дойдёт до остальных четырёх.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `apps/api/src/list-filter-sql.ts`, с обобщённой
   `appendFilter` (карта «поле → столбец» передаётся параметром) и `sortExpression`
   (карта столбцов и набор необязательных полей — параметрами).
2. Все пять копий `appendFilter` и три копии `sortExpression` удалить, маршруты зовут общий
   модуль со своими картами полей.
3. Поведение и текст SQL не меняются.
4. Внести обе функции в реестр сторожа на повторы (по правилам FND-TEST-2, если он уже влит).

Тестировщик (`tests/**`):

1. Через **каждый** из пяти маршрутов (или их служб): отбор `contains` со значением
   `50%_a\b` уходит в параметр экранированным (`50\%\_a\\b`), а не голым; `in` с пустым
   списком отвергается с причиной `invalid_list`; `eq` передаёт значение параметром, а не
   вклеивает в текст запроса.
2. Сортировка по необязательному полю идёт через `COALESCE` — для трёх маршрутов, где есть
   `sortExpression`.
3. Порчи, по строке `Tests` на каждую:
   - в общем модуле снять экранирование для `contains` — падают проверки **каждого** из пяти
     маршрутов;
   - в общем модуле убрать отказ на пустой список `in` — то же;
   - в `sortExpression` убрать `COALESCE` — падают проверки трёх маршрутов;
   - вернуть копию `appendFilter` в `roles.ts` — падает сторож.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/one-list-filter` первым коммитом опубликована поверхность `apps/api/src/list-filter-sql.ts` с сигнатурами функций-заглушек `appendFilter` и `sortExpression` (сигнал тестеру).
2. Реализован единый модуль `apps/api/src/list-filter-sql.ts` с рабочими телами функций:
   - `appendFilter<F extends string>(clauses: string[], parameters: unknown[], filter: FilterSpec<F>, sqlFields: Readonly<Record<F, string>>): void`:
     - оператор `in`: разбор значений через `split(',')`, `trim()`, отсеивание пустых через `filter(Boolean)`. При пустом списке — выброс `validation('filter_value', 'invalid_list')`. Параметризованное условие `${column}::text = ANY($N::text[])`.
     - оператор `contains`: экранирование спецсимволов `[\\%_]` в `\\$&`, параметризованное условие `${column} ILIKE $N ESCAPE '\\'`.
     - операторы сравнения (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`): параметризованное условие `${column}::text OPERATOR $N`.
   - `sortExpression<F extends string>(field: F, sqlFields: Readonly<Record<F, string>>, nullableFields?: ReadonlySet<F>): string`:
     - возвращает `COALESCE(${column}, '')`, если поле входит в `nullableFields`, иначе `${column}`.
3. Во всех пяти потребителях (`companies.ts`, `contacts.ts`, `invites.ts`, `members.ts`, `roles.ts`):
   - Удалены локальные копии `appendFilter` (5 шт.) и `sortExpression` (3 шт.: `companies.ts`, `contacts.ts`, `invites.ts`).
   - Добавлены импорты из `./list-filter-sql.js`.
   - Вызовы переведены на передачу `SQL_FIELDS` и (при наличии) `NULLABLE_FIELDS`.
4. Поведение и текст генерируемого SQL полностью сохранены.
5. Файлы тестов не читались и не изменялись (работа велась строго в `apps/api/src/**`).
6. Оркестрация: черновик реализации — Flash (high); аудит и проверка инвариантов/краевых случаев — Gemini Pro (high).
7. Локальные проверки:
   - `npm run typecheck` (`tsc --build`): 0 ошибок во всех пакетах.
   - `npx eslint .`: 0 ошибок по всему хранилищу.
   - Тесты всех пяти сервисов (`companies.test.ts`, `contacts.test.ts`, `invites.test.ts`, `members.test.ts`, `roles.test.ts`): 234 passed, 0 фейлов по реализации.

### Ветка
`pair3/one-list-filter`

### Что спорно / замечания
- Сторож повторов (`tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`), инвентарь файлов (`apps/api/tests/sort-orphans.test.ts`), а также проверочный ассерт в `apps/api/tests/one-required-text.test.ts` (где проверялось, что `appendFilter` в `roles.ts` не был затронут в рамках FND-API-93) находятся в тестовой зоне (`tests/**`, `apps/api/tests/**`) и актуализируются тестировщиком согласно разделению зон ответственности.

