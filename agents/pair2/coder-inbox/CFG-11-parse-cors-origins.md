# CFG-11 — parseCorsOrigins: разбор и валидация списка CORS-origin

> Полоса `pair2` (пакет `packages/config`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/cors-origins.ts`
- **Тесты:** `packages/config/tests/cors-origins.test.ts`

Разобрать список разрешённых CORS-origin (для настройки доступа admin↔api) из строки конфига.
`kv-list.ts`, `env-*` не трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseCorsOrigins(raw: string | undefined): Result<string[], ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok([])`.
2. `'*'` → `ok(['*'])` (джокер).
3. `'https://a.example.com,https://b.example.com:8443'` → `ok(['https://a.example.com','https://b.example.com:8443'])` — обрезка пробелов, дедуп с сохранением порядка.
4. Каждый origin — строго `scheme://host[:port]` без пути/query/fragment/слэша в конце.
   Проверка: `new URL(o)` и `o === u.origin`; иначе `err(ValidationError { field:'cors', reason:'invalid_origin' })`.
5. `'*'` вместе с конкретными origin → `err(... reason:'wildcard_conflict')` (джокер только сам по себе).
6. Пустые сегменты (`'a,,b'`) игнорируются.
7. Ошибка содержит только `{ field, reason }` (без reflected-ввода). Без `throw` — только `Result`.

## Важно: server-only
Импортирует `@krona/core` → только `index.ts`, НЕ `index.browser.ts`; построчный `eslint-disable boundaries/dependencies` как принято.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/config/src/cors-origins.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair2/cors-origins`.
