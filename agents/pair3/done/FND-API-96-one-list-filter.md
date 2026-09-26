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

---

## Отчёт тестировщика (agy3-test)

### Что сделано
1. Тесты написаны строго по тексту задания в тестовой зоне `tests/**` (`apps/api/tests/one-list-filter.test.ts`, `tests/registry/append-filter.ts`, `tests/registry/sort-expression.ts`, `apps/api/tests/sort-orphans.test.ts`, `apps/api/tests/one-required-text.test.ts`). Файлы реализации `src/**` не читались и не изменялись в рамках поставки (дисциплина `PAIRED-TESTING.md` соблюдена).
2. Через службы каждого из пяти маршрутов (`companies`, `contacts`, `invites`, `members`, `roles`):
   - Отбор `contains` со значением `50%_a\b` проверен: уходит в параметр запроса экранированным (`%50\%\_a\\b%`), в SQL генерируется `ILIKE $N ESCAPE '\\'`, неэкранированное значение `50%_a\b` отсутствует в параметрах.
   - Оператор `in` с пустым списком (`''`, `'   '`, `'  ,  '`): отвергается с выбросом `ValidationError` с `field: 'filter_value'`, `reason: 'invalid_list'`.
   - Оператор `eq`: передаёт значение параметром в `$N`, значение не вклеивается в текст запроса, SQL использует параметризованное условие `${column}::text = $N`.
3. Сортировка по необязательным полям проверена через службы трёх маршрутов, использующих `sortExpression`:
   - `companies`: сортировка по необязательному полю `tax_number` оборачивается в `COALESCE(tax_number, '')`. Обязательное поле `name` не оборачивается.
   - `contacts`: сортировка по необязательному полю `email` оборачивается в `COALESCE(email, '')`. Обязательное поле `id` не оборачивается.
   - `invites`: сортировка по необязательному полю `accepted_at` оборачивается в `COALESCE(accepted_at, '')`. Обязательное поле `id` не оборачивается.
4. Добавлены модульные проверки функций `appendFilter` и `sortExpression` (`contains`, `in`, `eq`, `ne` со знаком `<>`, `gt`, `gte`, `lt`, `lte`, `sortExpression` с `COALESCE`).
5. Проверено сведение и чистота структуры:
   - Во всём `apps/api/src` ровно по одному определению `appendFilter` и `sortExpression` — в `list-filter-sql.ts`.
   - Все 5 потребителей импортируют `appendFilter` из `./list-filter-sql.js`, локальные копии удалены.
   - Все 3 потребителя импортируют `sortExpression` из `./list-filter-sql.js`, локальные копии удалены.
   - Функции не экспортируются наружу в `apps/api/src/index.ts`.
6. Сторож повторов (FND-TEST-2):
   - Добавлены модули записей реестра `tests/registry/append-filter.ts` и `tests/registry/sort-expression.ts`.
   - Проверено включение в `CONSOLIDATED_REGISTRY` с областью `apps/api/src` и домом `apps/api/src/list-filter-sql.ts`.
   - Актуализирован инвентарь `LIVE_MODULES` в `apps/api/tests/sort-orphans.test.ts` (добавлен `list-filter-sql.ts`).
   - Удалён устаревший проверочный ассерт в `apps/api/tests/one-required-text.test.ts`, где ожидалось наличие нетронутых копий `appendFilter` до реализации FND-API-96.
7. Проверены все 4 мутационные порчи задания (по строке `Tests` на каждую):
   - Порча (1): в общем модуле снять экранирование для `contains`: падают проверки всех 5 маршрутов и юнит-тест (`Tests  6 failed | 27 passed (33)`).
   - Порча (2): в общем модуле убрать отказ на пустой список `in`: падают проверки всех 5 маршрутов и юнит-тест (`Tests  6 failed | 27 passed (33)`).
   - Порча (3): в `sortExpression` убрать `COALESCE`: падают проверки всех 3 маршрутов и юнит-тест (`Tests  4 failed | 29 passed (33)`).
   - Порча (4): вернуть копию `appendFilter` в `roles.ts`: падает сторож повторов (`Tests  1 failed | 19 passed (20)` в `guard-against-repeats.test.ts`).
   *(После фиксации результатов мутационных проверок рабочая копия `src/**` полностью восстановлена без единого изменения).*

### Результаты прогона гейта
- `npm run lint` (`eslint .`) — **ОК** (0 ошибок по всему хранилищу).
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок во всех 15 пакетах).
- `npm test` (`vitest run`) — **ОК** (340 test files passed, 1 skipped, 14251 passed, **0 failed**).
- `npm run build` (`turbo run build`) — **ОК** (15 пакетов собраны успешно).

### Статус
Всё зелёное: 0 фейлов, полный гейт подтверждён, заглушек нет. Файл задачи перенесён в `agents/pair3/done/`.


