# API-6 — parseDateRange: безопасный разбор диапазона дат

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/date-range.ts`
- **Тесты:** `apps/api/tests/date-range.test.ts`

Помощник разбора `?from=&to=` для фильтров отчётов/списков — с валидацией порядка и
жёстким максимальным диапазоном (чтобы `from=1970&to=2999` не тянул всю базу).

## Сигнатура (кодер публикует первым коммитом)
```ts
// стиль Result/ошибки — как уже принято в apps/api (не тащить новый паттерн)
export interface DateRange { from: Date; to: Date; }
export function parseDateRange(query: URLSearchParams, opts?: { maxSpanDays?: number; defaultSpanDays?: number }): Result<DateRange, ValidationError>;
```

## Требования (тестер проверяет их)
1. Даты — строго **ISO-8601** (`YYYY-MM-DD` или полный ISO). Мусор (`abc`, `2026-13-40`)
   → `ValidationError`, не `Invalid Date`.
2. `from` ≤ `to`. Если `from > to` → `ValidationError`.
3. **Жёсткий максимум диапазона** `maxSpanDays` (по умолчанию, напр., 366): превышение
   → **ошибка**, не тихое сжатие.
4. Отсутствие обоих параметров → дефолт (последние `defaultSpanDays`, напр. 30, до «сейчас»)
   ИЛИ ошибка — выбери разумное поведение и опиши в отчёте. Отсутствие одного из двух →
   ошибка (неоднозначно).
5. Без throw — только `Result`. Не зависеть от локали/пояса хоста при парсинге (UTC).

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `apps/api/src/date-range.ts` + тесты. Существующие модули не менять
(не дублировать sort/pagination). Ветка `pair3/date-range`.

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/date-range`
- **Что сделано:**
  - Реализован модуль `apps/api/src/date-range.ts` с экспортом интерфейсов `DateRange`, `DateRangeOptions`, констант `DEFAULT_MAX_SPAN_DAYS = 366`, `DEFAULT_SPAN_DAYS = 30` и функции `parseDateRange`.
  - Строгий парсер ISO-8601 без зависимости от локали и часового пояса хоста (чистый UTC):
    - Поддерживает формат только даты `YYYY-MM-DD` (нормализуется в полночь UTC: `00:00:00.000Z`).
    - Поддерживает полный ISO-8601 таймштамп `YYYY-MM-DDTHH:mm[:ss][.sss][Z|±HH:mm]`.
    - Строгая проверка календарной корректности даты (`isValidCivilDate`: дни в месяцах с учётом високосных годов, исключение некорректных дат вроде `2026-02-30` или `2026-13-40`).
    - Некорректные форматы и календарный мусор возвращают `ValidationError` (`invalid_date`), исключая появление `Invalid Date` или выброс необработанных исключений.
  - Валидация порядка: `from <= to`. Если `from > to`, возвращается `ValidationError` (`invalid_range`).
  - Проверка максимального интервала: интервал строго ограничен `maxSpanDays` (дефолт 366 дней). При превышении возвращается `ValidationError` (`max_span_exceeded`).
  - Обработка отсутствия параметров:
    - При отсутствии обоих параметров (`from === null && to === null`) применяется дефолтный диапазон: `to = now` (по умолчанию текущая дата или переданный через опции `opts.now`), `from = to - defaultSpanDays * 86_400_000`.
    - Проверяется инвариант `defaultSpanDays <= maxSpanDays`.
    - При отсутствии ровно одного из двух параметров возвращается `ValidationError` (`missing_from` / `missing_to`).
  - Функция никогда не делает `throw`, а возвращает `Result<DateRange, ValidationError>` (`ok` / `err`).
  - Оркестрация двумя моделями:
    - Черновик: Flash (high).
    - Доработка и аудит краевых случаев: Gemini Pro (high).
  - Пройдены проверки качества кода:
    - `npm run lint` — 0 ошибок.
    - `npm run typecheck` — 0 ошибок.
    - `npm run build` — 15 пакетов собраны без ошибок.
  - Строго соблюдены границы ролей (PAIRED-TESTING): изменения внесены исключительно в `apps/api/src/date-range.ts`, файлы тестов (`tests/**`) не читались и не изменялись.
- **Что спорно:**
  - Нет. Выбрано поведение по п. 4 спецификации: при отсутствии обоих параметров возвращается интервал за последние `defaultSpanDays` (30) дней до `now`.

