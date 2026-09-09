# API-16 — parseAcceptLanguage: разбор заголовка Accept-Language по q-значениям

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/accept-language.ts`
- **Тесты:** `apps/api/tests/accept-language.test.ts`

Чистая функция: разобрать `Accept-Language` в упорядоченный по предпочтению список языковых тегов
(для локализованных ответов; i18n у нас есть). Тот же навык q-значений, что в `json-accept.ts`, но
`json-accept.ts` не трогать. Подключение — отдельно; `server.ts` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface LanguageRange {
  readonly tag: string; // напр. 'en-US', 'fr', '*'
  readonly q: number;   // 0..1
}

export function parseAcceptLanguage(header: string | undefined): Result<LanguageRange[], ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok([])` (нет предпочтений).
2. `'en-US,en;q=0.9,fr;q=0.8'` → `ok([{tag:'en-US',q:1},{tag:'en',q:0.9},{tag:'fr',q:0.8}])`.
3. Сортировка по `q` по убыванию; при равном `q` — **стабильно** сохраняется порядок из заголовка.
4. `q` по умолчанию `1`, если не указан. `q` вне диапазона клампится: `>1`→`1`, `<0`→`0`; нечисловой `q`→`1`.
5. Записи с итоговым `q === 0` исключаются из результата (RFC: «не приемлемо»).
6. Джокер `'*'` допустим как тег.
7. Регистр тега сохраняется как во вводе (не менять). Обрезка пробелов вокруг тегов и параметров.
8. Пустые/битые сегменты (пустой тег) пропускаются. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `apps/api/src/accept-language.ts` + тесты. `json-accept.ts`, `server.ts` не трогать.
Ветка `pair3/accept-language`.
