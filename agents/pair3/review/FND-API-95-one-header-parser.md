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
