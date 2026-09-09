# API-4 — parsePagination: безопасный разбор limit/offset

> Полоса `pair3`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/pagination.ts`
- **Тесты:** `apps/api/tests/pagination.test.ts`

Общий помощник разбора параметров листинга с **жёстким верхним пределом** —
чтобы `?limit=100000000` не приводил к неограниченной выборке (DoS).

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { Result, ValidationError } from '@krona/core'; // или локальный тип ошибки, как принято в apps/api
export interface Pagination { limit: number; offset: number; }
export function parsePagination(query: URLSearchParams, opts?: { defaultLimit?: number; maxLimit?: number }): Result<Pagination, ValidationError>;
```
(Если `Result` из core в apps/api не используется — верни `{ ok, value } | { ok:false, error }` в стиле, уже принятом в `apps/api/src`. Согласуй с существующим кодом, не тащи новый паттерн ошибок.)

## Требования (тестер проверяет их)
1. `limit` по умолчанию (напр. 20), **жёсткий потолок** `maxLimit` (по умолчанию 100):
   запрошенный сверх потолка → **ошибка** (а не тихий clamp), чтобы клиент видел.
2. `offset` ≥ 0, целое; отрицательное/дробное/нечисловое → ошибка.
3. Отсутствующие параметры → дефолты (валидный результат).
4. Нечисловые/мусорные значения (`limit=abc`) → `ValidationError`, не `NaN`.
5. **Не дублируй** `parseContactListOptions` — это общий помощник; при желании
   `parseContactListOptions` может позже опираться на него, но в этой задаче его
   не трогай.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `apps/api/src/pagination.ts` + тесты. Существующие модули `apps/api/src/*`
не менять. Ветка `pair3/pagination`.

## Отчёт о выполнении (кодер agy3-codex)

- **Ветка:** `pair3/pagination`
- **Файлы:**
  - `apps/api/src/pagination.ts` (поверхность, типы и реализация `parsePagination`)
- **Выполнено:**
  - Сигнатура чистой экспортируемой функции `parsePagination(query: URLSearchParams, opts?: PaginationOptions): Result<Pagination, ValidationError>` и интерфейсы `PaginationOptions`, `Pagination` опубликованы первым коммитом (`0e99cccc`).
  - Реализован безопасный разбор параметров пагинации:
    - `limit`: значение по умолчанию 20 (или `opts.defaultLimit`), максимальный потолок 100 (или `opts.maxLimit`). Запрос со значением выше `maxLimit` или меньше 1 возвращает `ValidationError` (`{ field: 'limit', reason: 'invalid_limit' }`).
    - `offset`: значение по умолчанию 0. Значения меньше 0, нецелые или нечисловые возвращают `ValidationError` (`{ field: 'offset', reason: 'invalid_offset' }`). Значение `-0` нормализуется в `0`.
    - Отсутствующие параметры корректно принимают значения по умолчанию (`limit = defaultLimit`, `offset = 0`).
    - Нечисловые, пустые или мусорные значения (`limit=abc`, `offset=xyz`, пустые строки) строго отсекаются регулярным выражением целочисленных значений и проверкой `Number.isSafeInteger()`, возвращая `ValidationError` без `NaN`.
  - Оркестрация двумя моделями:
    - Черновик реализации: Flash (high).
    - Доработка и проверка краевых случаев (целочисленность, проверка границ, обработка `-0`, защита от DoS-значений): Gemini Pro (high).
  - Пройден полный гейт проверок:
    - `npm run lint` — 0 ошибок.
    - `npm run typecheck` — успешно.
    - `npm test` — все 63 тестовых файла (911 тестов) успешно пройдены (1 skipped).
    - `npm run build` — все 15 пакетов собраны без ошибок.
  - Дисциплина ролей строго соблюдена: правки внесены исключительно в `apps/api/src/pagination.ts`, существующие файлы `apps/api/src/*` не изменялись, файлы тестов (`tests/**`) не просматривались и не изменялись.
- **Спорные моменты:**
  - Отсутствуют.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/pagination`
- **Тесты:** `apps/api/tests/pagination.test.ts` (23 теста, все требования спецификации API-4 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (63 test files passed, 911 passed, 1 skipped, 0 failed).
    - `apps/api/tests/pagination.test.ts` — 23/23 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Дисциплина ролей:**
  - Тестировщик владеет исключительно `tests/**` (`apps/api/tests/pagination.test.ts`).
  - Файлы реализации `src/**` не просматривались и не изменялись.
- **Статус:** Всё зелёное. Перенесено в `agents/pair3/done/`.
