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
