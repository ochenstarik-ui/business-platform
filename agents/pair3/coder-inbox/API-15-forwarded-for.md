# API-15 — parseForwardedFor: клиентский IP из X-Forwarded-For

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/forwarded-for.ts`
- **Тесты:** `apps/api/tests/forwarded-for.test.ts`

Чистая функция: извлечь исходный клиентский IP из заголовка `X-Forwarded-For` (API работает
за прокси Caddy). Левый элемент списка — исходный клиент. Полезно для аудита/логов/rate-limit.
`server.ts` не трогать (подключение — отдельно).

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseForwardedFor(header: string | string[] | undefined): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `err(ValidationError { field:'x-forwarded-for', reason:'missing' })`.
2. `'203.0.113.1, 70.41.3.18, 150.172.238.178'` → `ok('203.0.113.1')` (крайний левый = исходный клиент).
3. Одиночный адрес `'203.0.113.7'` → `ok('203.0.113.7')`.
4. Если `header` — массив (повтор заголовка), берётся первый элемент, затем крайний левый адрес из него.
5. Обрезка пробелов вокруг адресов; ведущие пустые элементы (`', 203.0.113.1'`) пропускаются до первого непустого.
6. Извлечённый адрес не должен содержать пробелов/запятых/управляющих символов (U+0000..U+001F) — иначе `err(... reason:'invalid_client')`.
7. Полную валидацию формата IPv4/IPv6 НЕ делать (широко) — достаточно непустого токена без пробелов и control-символов.
8. Без `throw` — только `Result`. Ошибка содержит только `{ field, reason }`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `apps/api/src/forwarded-for.ts` + тесты. `server.ts` не трогать. Ветка `pair3/forwarded-for`.
