# PILOT-7 — collectResults: сборка массива Result

> Полоса `pair` (пара-1). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> ⚠️ Реализуй ПОЛНОСТЬЮ (не заглушку) — доведи до зелёного `npm test` до переноса в review.
> Импорты — из пакета/локальных модулей (`./result.js`), НЕ из `../../*/dist/*`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/result-collect.ts`
- **Тесты:** `packages/core/tests/result-collect.test.ts`
- **Экспорт:** в `packages/core/src/index.ts` (кодер)

Дополняет существующие `map/mapErr/flatMap` в `result.ts` (их НЕ дублировать, переиспользовать типы оттуда).

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result } from './result.js';
// Собирает массив Result в Result массива: первая ошибка — короткое замыкание.
export function collectResults<T, E>(results: readonly Result<T, E>[]): Result<T[], E>;
// Разделяет на успехи и ошибки (без короткого замыкания).
export function partitionResults<T, E>(results: readonly Result<T, E>[]): { values: T[]; errors: E[] };
```

## Требования (тестер проверяет их)
1. `collectResults`: все `ok` → `ok([...values])` в исходном порядке; первый `err` →
   этот же `err` (короткое замыкание, дальнейшие не проверяются). Пустой массив → `ok([])`.
2. `partitionResults`: возвращает ВСЕ успехи и ВСЕ ошибки, порядок сохранён; пустой → `{values:[],errors:[]}`.
3. Чистые функции, без мутации входного массива, без throw.
4. Никаких `any`; дженерики сохраняют типы.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `result-collect.ts` + тесты + строка экспорта. `result.ts` не менять.
Ветка `pair/collect-results`.
