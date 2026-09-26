# Post-merge audit — grok — 9bfa70cd

- **Аналитик:** grok
- **Диапазон:** `93b196923971cf1f8e86b4860272baacd3c23c71..9bfa70cdd28ce6a9ab5cfb4b8b546181ac02319b`
- **Короткий SHA:** `9bfa70cd`
- **Merge tip:** `9bfa70cd` — Merge PR #864 «Задача pair3: один построитель отбора в списках (FND-API-96, У-43)». В тот же диапазон входят код-мержи PR #863 `FND-API-95` (один разбор параметров заголовка, `5769800e`) и PR #861 `FND-DB-40` (один модуль белого списка столбцов и `RETURNING`, `1b3d2875`), плюс документы задач `FND-CORE-86`, `FND-CFG-44`, `FND-DB-41`. Кода построителя отбора списков (FND-API-96) в диапазоне нет — только текст задачи.
- **Код в диапазоне:** `apps/api/src/header-params.ts` (новый), перевод `Accept` / `Accept-Language` на него; `packages/db/src/column-allowlist.ts` (новый), перевод `delete-query` / `write-query` на него; реестр сторожа повторов; тесты. Таймаут Caddy в `serve-admin.test.ts` увеличен с 15 с до 30 с — продуктового кода не касается.
- **Дата:** 2026-09-26
- **Инструменты:** `git diff` / `git log` только этого диапазона; побайтовое сравнение тел до переноса; прогон обоих коммитов через esbuild (одни и те же входы в `requireJsonAccept`, `parseAcceptLanguage`, `negotiateLocale`, `buildDeleteQuery`, `buildInsertQuery`, `buildUpdateQuery`, `buildUpsertQuery`). Полный `npm test` не запускался. Отчёты других аналитиков не читались.

## Находки

Нет. Ниже — что именно сравнивалось и где поведение сознательно сдвинулось в рамках задания, без дефекта.

## Проверенные области — чисто

### Деньги / количества / графики

Проверил дифф `*.ts` на `parseFloat`, `toFixed`, `bigint`, `Number(` и денежные поля. Чисто.

- Единственный `Number(` в добавленном коде — вес HTTP `q` в `apps/api/src/header-params.ts:6` (`parseQValue`). Это множитель 0..1 у `Accept` / `Accept-Language`, не минорные единицы и не ряд графика. `Number` здесь не зависит от десятичного разделителя хоста: `Number("0,1")` даёт `NaN` и на `ru-RU` (проверено при локали процесса `ru-RU`), функция возвращает вес по умолчанию `1`. Явный ноль по-прежнему ноль: `q=0`, `q=0.0`, `q=0.000`, `q="  0  "`, `q=0x0`, `q=+0`, `q=-0`.
- В построителях SQL столбец `amount_minor` остаётся идентификатором в кавычках, значение уходит в `$n`. На `93b19692` и на `9bfa70cd` один и тот же `DELETE` по `tenant_id` + `id` с `RETURNING "amount_minor"` даёт один и тот же текст запроса. Графиков в диффе нет.

### Сдвиг `Accept` при сведении `parseQValue` — заданное поведение

Задание `FND-API-95` потребовало один строгий разбор: повторный `.trim()` и `Number.isFinite`, как уже было в `Accept-Language`. Старый `Accept` использовал `Number.isNaN` и не делал второй `trim`. Сравнение всех заголовков из прогона: `parseAcceptLanguage` и `negotiateLocale` (`supported: ['ru','en']`, fallback `ru`, и вторая пара `en-US` / `ru`) — **ноль расхождений**. У `requireJsonAccept` расходятся ровно входы, где старый разбор случайно получал `q=0` из не-числа:

| Заголовок | `93b19692` | `9bfa70cd` |
|---|---|---|
| `application/json;q=-Infinity` | `not_acceptable` | успех (вес заменён на 1) |
| `application/json;q=-1e309` | `not_acceptable` | успех |
| `application/json;q="  -Infinity  "` | `not_acceptable` | успех |
| `*/*;q=-Infinity` | `not_acceptable` | успех |
| `application/json;q="   "` и `q="\t"` | `not_acceptable` | успех |
| `application/json;q=Infinity` | успех | успех (оба кладут вес 1) |
| `application/json;q=0`, `q="  0  "`, `q=0.0` | `not_acceptable` | `not_acceptable` |

Почему это не дефект. Плюс-бесконечность старый `Accept` и раньше зажимал до 1 веткой `num > 1` — `isFinite` её не ослабляет. Минус-бесконечность и строка из одних пробелов внутри кавычек не являются весом `q=0` по грамматике (`qvalue` — это `0`/`1` с не больше чем тремя цифрами). Старый путь превращал их в ноль из-за `Number("-Infinity") <= 0` и `Number("   ") === 0`. Новый путь считает такое значение неразобранным и ставит вес по умолчанию 1 — то же, что пустые кавычки `q=""` делали и на родителе. Явный отказ `q=0` сохраняется. Проверки `apps/api/tests/json-accept.test.ts` этот сдвиг фиксируют (`q=-Infinity` и `q="   "` ждут успех, `q="  0  "` ждёт `not_acceptable`).

Ошибка по-прежнему только `{ field: 'accept', reason: 'not_acceptable' }`. Канарейка `SECRET-CANARY-TOKEN-778899` в `JSON.stringify` ошибки не попадает.

### Изоляция арендаторов / SQL / RLS / секреты / непроверенный ввод

Проверил перенос белого списка и кавычки идентификаторов. Чисто: тексты запросов на tip совпали с родителем на всём наборе (удаление, вставка, обновление, upsert, в том числе `allowedColumns: null`, не-строки в списке, столбец вне списка, дубликат, пустое имя, имя с кавычкой).

- `parseAllowedSet` (`packages/db/src/column-allowlist.ts:9-22`) — то же тело, что было в обоих построителях: не-массив даёт пустой набор, не-строки выбрасываются. Пустой набор закрывает `WHERE` / `RETURNING` (`field_not_allowed`), а не «разрешить всё».
- `validateReturning` (`column-allowlist.ts:25-44`) взят из `write-query`: набор необязателен. Задание так и просило, если вызов без набора есть. Он есть и не новый: `buildUpsertQuery` (`write-query.ts:197`) при отсутствии `allowedColumns` передаёт `undefined`, и любой строковый столбец, прошедший `quoteIdentifier`, попадает в `RETURNING`. Так было на `93b19692`. `buildDeleteQuery` / `buildInsertQuery` / `buildUpdateQuery` набор передают всегда; сверка с родителем это подтвердила.
- Инъекция не исполняется, даже если имя столбца уже лежит в белом списке. Вход `whereEquals` / `returning` = `id"; DROP TABLE users; --` на tip даёт один идентификатор в кавычках, кавычка удвоена: `WHERE "id""; DROP TABLE users; --" = $1 RETURNING "id""; DROP TABLE users; --"`. Точка с запятой внутри кавычек, не граница оператора. Upsert без белого списка для `a"b; select pg_sleep(1)` даёт `RETURNING "a""b; select pg_sleep(1)"` — тоже один идентификатор. Таблица `public.users; drop` режется `quoteQualifiedIdentifier` на `"public"."users; drop"`. Оба коммита строят одно и то же.
- Ошибки валидации не отражают сырое имя: `message` — это код `VALIDATION_ERROR`, в `details` только `field` и `reason`.
- RLS и отбор по арендатору этот мерж не менял. Секретов, ключей и паролей в добавленных строках нет (`secret_token` / `password_hash` — имена столбцов в проверках, не значения).
- Замечание приёмки `FND-API-95` (кавычки в `Accept` не ловят порчу) в этом диапазоне закрыто тестом, и код кавычки учитывает. `text/html;foo="x, application/json;q=1"` и на родителе, и на tip — один элемент `text/html`, ответ `not_acceptable`. Если кавычки выключить, запятая внутри даёт второй элемент `application/json;q=1"`, `parseQValue('1"')` снимает хвостовую кавычку и получает вес 1, ответ становится «принять». Проверка `json-accept.test.ts:612` и порча на строке 648 ждут именно `not_acceptable`. Для `Accept-Language` вход `en;note="comma,inside", ru;q=0.9` без учёта кавычек добавляет третий тег `inside"`; проверка сверяет список целиком, поэтому тоже падает. Разбор `en;note="SECRET-CANARY,ru"` возвращает только `{ tag: 'en', q: 1 }` — канарейка не становится языком.
- `negotiateLocale` отдаёт строку из `supported` или fallback, не сырой тег. `zz;note=SECRET-CANARY` при fallback `ru` даёт `ru`.

### Локали ru/en и пояс хоста

Проверил новые строки, `toLowerCase` и даты. Чисто.

- Ключей интерфейса дифф не добавляет. Русский текст — комментарии, имена проверок, подписи реестра сторожа и файлы задач. Пары ru/en экрана нет.
- Сравнение языковых тегов — `toLowerCase()`, не `toLocaleLowerCase`. При локали процесса `ru-RU` `'I'.toLowerCase()` остаётся `'i'` (`'I'.toLocaleLowerCase('tr')` дало бы `'ı'` — этот вызов в коде не используется). Расхождение переговоров локали между коммитами — ноль, включая `en-US` / `en-GB` / `ru-RU` / `*;q=0`.
- `Date`, `Intl`, `timeZone`, `localeCompare` в диффе кода нет. Задача про строки дат (`FND-CORE-86`) — только документ в `agents/pair/coder-inbox/`, кода нет.

### Регрессии переноса и вакуумные тесты

Проверил, что сведение само по себе не сдвинуло построители и что новые проверки не прячут отказ. Отдельной находки нет.

- Определения `parseQValue`, `splitRespectingQuotes`, `parseAllowedSet`, `validateReturning` на tip ровно по одному, в новых модулях (`git grep` по `9bfa70cd`). Тела `splitRespectingQuotes` и `parseAllowedSet` совпадают с копиями на родителе. `parseQValue` совпадает с копией из `accept-language.ts` (строгий вариант). `validateReturning` совпадает с копией из `write-query.ts`.
- `it.skip` / `it.fails` / `test.skip` / `describe.skip` / `it.todo` в добавленных проверках нет. `catch` в новом коде тестов нет.
- Порчи в `packages/db/tests/one-column-allowlist.test.ts` («Порча 1–3») и в `tests/guard-against-repeats.test.ts` гоняют локальную копию или подставные файлы, а не подменяют импорт боевого модуля. Рядом есть вызов настоящего `validateReturning` / `buildDeleteQuery` / `buildInsertQuery` и настоящего `checkRepeats` по снимку с второй копией символа. Канонический запрет столбца вне списка эти проверки требуют (`field_not_allowed`). Убрать сверку с набором в боевом `validateReturning` роняет именно их, не только «дефектную» локальную функцию.
- Слабее, но дефекта под этим нет. Проверка не-строки в `RETURNING` (`one-column-allowlist.test.ts:263`) принимает и `field: 'returning'`, и `field: 'identifier'`, причину не сверяет — лишь что она определена. Боевой код отсекает не-строку раньше `quoteIdentifier` и возвращает `{ field: 'returning', reason: 'field_not_allowed' }` (`column-allowlist.ts:42-43`). Проверка «незакрытые кавычки» (`header-params.test.ts:66`) смотрит только `not.toThrow()`. Сам разбор при этом запятую внутри незакрытой кавычки не режет (`a, "unclosed, string` → два элемента, второй с запятой) и исключения не бросает. `if (!char) continue` в `header-params.ts:27` нулевой байт не выкидывает: `'\0'` в JS истинно, `a,\0b` остаётся `['a', '\0b']`. `application/json\0` не становится допустимым `application/json` ни на родителе, ни на tip.
- Замечание приёмки про вакуумную порчу кавычек (`application/json;profile="a,b"` остаётся «принять» и без кавычек) учтено отдельным входом, который меняет ответ. Старый пример в файле остался как положительная проверка и сам по себе порчу не ловит; ловит соседний.
