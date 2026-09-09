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

## Замечание приёмки (2026-09-09) — НЕ реализовано, НЕ влито
`apps/api/src/date-range.ts` содержит только **сигнатуру-заглушку**: `parseDateRange`
бросает `Error('Not implemented')`, тело не написано → **все 26 тестов**
`date-range.test.ts` падают («Not implemented»). Гейт не был пройден.

**Кодер:** реализуй ТЕЛО `parseDateRange` по требованиям выше (ISO-8601 в UTC,
`from ≤ to`, `maxSpanDays` как ошибка (не clamp), дефолты, без throw — только `Result`).
Заглушку `throw` убрать.
**Тестер:** НЕ переноси задачу в `done`, пока `npm run test` (из корня) не даёт **0 фейлов**
по `date-range`. Перепушь ту же ветку `pair3/date-range`.
