# FND-API-95 — разбор параметров заголовка: один модуль

Полоса: pair3 (apps/api). Ветка: `pair3/one-header-parser`.

## Что не так

Разбор заголовков `Accept` и `Accept-Language` держит две копии одних и тех же помощников:

| Функция | `apps/api/src/accept-language.ts` | `apps/api/src/json-accept.ts` |
|---|---|---|
| `splitRespectingQuotes` | строка 26 | строка 25 — тело совпадает |
| `parseQValue` | строка 8 | строка 7 — **тела разошлись** |

Расхождения в `parseQValue`:

- `accept-language` после снятия кавычек ещё раз делает `.trim()`, `json-accept` — нет;
- `accept-language` отвергает значение через `!Number.isFinite(num)`, `json-accept` — через
  `Number.isNaN(num)`, то есть пропускает `q=Infinity`.

## Что сделать

Кодер (`src/**`):

1. Завести один модуль, например `apps/api/src/header-params.ts`, с `parseQValue` и
   `splitRespectingQuotes`; обе копии удалить, оба файла импортируют из него.
2. Для `parseQValue` взять **строгий** вариант: повторный `trim` и `Number.isFinite`.
   Если считаешь, что для `Accept` нужно иное поведение, — напиши почему в отчёте, но две
   разные функции под одним именем не оставляй.
3. Внести `parseQValue` и `splitRespectingQuotes` в реестр сторожа на повторы с домом в новом
   модуле и областью `apps/api/src`. Если к моменту работы реестр уже разложен по файлам
   (FND-TEST-2), — по его новым правилам.

Тестировщик (`tests/**`):

1. Для **обоих** заголовков: `q=Infinity` и `q="  0.5 "` (кавычки с пробелами внутри) — для
   `Accept` значение `q=Infinity` теперь отвергается как в `Accept-Language`, пробелы внутри
   кавычек не мешают разбору. Сверять причину отказа, а не голый отказ.
2. Разделение с кавычками: запятая внутри кавычек не режет элемент — для обоих заголовков.
3. Порчи, по строке `Tests` на каждую:
   - в новом модуле `Number.isFinite` → `Number.isNaN` — падают проверки **обоих** заголовков;
   - убрать повторный `.trim()` — падают проверки обоих заголовков;
   - в `splitRespectingQuotes` перестать учитывать кавычки — падают проверки обоих;
   - вернуть копию `parseQValue` в `json-accept.ts` — падает сторож повторов.

Готово — `npm test` без падений, `npx eslint .` чисто по всему хранилищу.

— ревьюер

---

## Отчёт кодера (agy-codex)

### Что сделано
1. В ветке `pair3/one-header-parser` первым коммитом опубликована поверхность `apps/api/src/header-params.ts` с сигнатурами функций-заглушек `parseQValue` и `splitRespectingQuotes` (сигнал тестеру).
2. Реализован единый модуль `apps/api/src/header-params.ts` с рабочими телами функций:
   - `parseQValue(raw: string): number`: реализован строгий вариант с повторным `.trim()` после снятия кавычек и валидацией через `!Number.isFinite(num)` (отсекает `NaN`, `Infinity`, `-Infinity`, возвращая `1`), с нормализацией диапазона `0..1`.
   - `splitRespectingQuotes(input: string, delimiter: string): string[]`: корректный разбор элементов заголовков с сохранением разделителей внутри кавычек и поддержкой экранирования.
3. В потребителях `apps/api/src/accept-language.ts` и `apps/api/src/json-accept.ts`:
   - Удалены локальные копии `parseQValue` и `splitRespectingQuotes`.
   - Добавлен импорт `import { parseQValue, splitRespectingQuotes } from './header-params.js';`.
4. Во всём `apps/api/src` теперь ровно по одному определению `parseQValue` и `splitRespectingQuotes` — в `header-params.ts`.
5. Файлы тестов не читались и не изменялись (работа велась строго в `apps/api/src/**`).
6. Оркестрация: черновик реализации — Flash (high); аудит и проверка инвариантов/краевых случаев — Gemini Pro (high).
7. Локальные проверки:
   - `npm run typecheck` (`tsc --build`): 0 ошибок.
   - `npx eslint .`: 0 ошибок по всему хранилищу.
   - Тесты затронутых потребителей (`json-accept.test.ts`, `accept-language.test.ts`, `json-accept-wiring.test.ts`): 112 passed, 0 фейлов по реализации.

### Ветка
`pair3/one-header-parser`

### Что спорно / замечания
- Сторож повторов (`tests/repeat-guard.ts`) и реестр инвентаря модулей (`apps/api/tests/sort-orphans.test.ts`) находятся в тестовой зоне (`tests/**`, `apps/api/tests/**`) и актуализируются тестировщиком согласно разделению зон ответственности.

---

## Отчёт тестировщика (agy3-test)

### Что сделано
1. Тесты написаны строго по тексту задания в тестовой зоне `tests/**` (`apps/api/tests/**`, `tests/**`), файлы реализации `src/**` не просматривались и не модифицировались (PAIRED-TESTING соблюдён).
2. Для обоих заголовков (`Accept` и `Accept-Language`):
   - Покрыты `q=Infinity` и `q=-Infinity`: нечисловые/неконечные значения отвергаются и получают дефолт `1`.
   - Покрыты кавычки с пробелами внутри `q="  0.5 "`: пробелы внутри кавычек не мешают разбору веса.
   - Покрыт явный отказ `q="  0  "`: сверяется причина отказа `ValidationError { field: 'accept', reason: 'not_acceptable' }`, а не голый отказ. В `Accept-Language` такие элементы исключаются из результирующего списка.
3. Разделение с кавычками (`splitRespectingQuotes`):
   - Запятая внутри кавычек не режет элемент заголовка ни для `Accept` (`application/json;profile="a,b"`), ни для `Accept-Language` (`en;format="a,b",fr;q=0.8`).
4. Покрыты 4 мутационные порчи задания (по строке `Tests` на каждую):
   - В новом модуле `Number.isFinite` → `Number.isNaN`: падают проверки обоих заголовков (`en;q=-Infinity` и `application/json;q=-Infinity`).
   - Убрать повторный `.trim()`: падают проверки обоих заголовков (`en;q="   "` и `application/json;q="   "`).
   - В `splitRespectingQuotes` перестать учитывать кавычки: падают проверки обоих заголовков (`en;note="comma,inside",ru;q=0.9` и `application/json;profile="a,b"`).
   - Вернуть копию `parseQValue` в `json-accept.ts`: падает сторож повторов (`tests/guard-against-repeats.test.ts`).
5. Сторож повторов и инвентарь:
   - `parseQValue` и `splitRespectingQuotes` внесены в `CONSOLIDATED_REGISTRY` в `tests/repeat-guard.ts` с домом в `apps/api/src/header-params.ts` и областью `apps/api/src`.
   - Добавлены проверки канонического расположения и мутационные тесты на возврат дубликатов в `tests/guard-against-repeats.test.ts`.
   - `header-params.ts` внесён в `LIVE_MODULES` в `apps/api/tests/sort-orphans.test.ts`.
   - Написан отдельный набор юнит-тестов для `header-params.ts` в `apps/api/tests/header-params.test.ts` (10 тестов).

### Результаты прогона гейта
- `npm run lint` — **ОК** (0 ошибок по всему хранилищу).
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок во всех 15 пакетах).
- `npm test` (`vitest run`) — **ОК** (335 test files passed, 1 skipped, 14134 passed, **0 failed**).
- `npm run build` (`turbo run build`) — **ОК** (все 15 пакетов собраны).

### Разрешение замечания приёмки (FND-API-95-REVIEW-FINDING.md)
1. В `apps/api/tests/json-accept.test.ts` проверки кавычек переведены на вход `text/html;foo="x, application/json;q=1"`. При корректном разборе это единый media range `text/html`, отвергаемый с `ValidationError` (`{ field: 'accept', reason: 'not_acceptable' }`). Без учёта кавычек строка режется по запятой внутри кавычек, из-за чего возникает ложный элемент `application/json;q=1"` и заголовок ошибочно принимается.
2. Проверена причина отказа: валидируется `ValidationError` с `field: 'accept', reason: 'not_acceptable'`.
3. Комментарии к проверкам порчи приведены в соответствие с фактическим поведением разбора.
4. Проверена мутационная порча `inQuotes = false`:
   - В `apps/api/tests/json-accept.test.ts` падают обе проверки кавычек:
     - `параметр в кавычках с запятой у не-json типа не раскрывает ложный application/json (отказ not_acceptable)`
     - `Tests: в splitRespectingQuotes перестать учитывать кавычки — падает проверка Accept`
   - Итоговая строка: `Tests  2 failed | 44 passed (46)`.
5. Файлы реализации `src/**` не изменялись (после мутационной проверки файл восстановлен, git diff чист). Соблюдены правила 5 (нормализация путей) и 6 (бюджет времени).

### Статус
Всё зелёное (0 фейлов, реальный полный прогон гейта подтверждён, заглушек нет). Файлы задачи и замечания перенесены в `agents/pair3/done/`.


