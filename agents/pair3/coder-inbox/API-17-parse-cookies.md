# API-17 — parseCookies: разбор заголовка Cookie в Record

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/cookies.ts`
- **Тесты:** `apps/api/tests/cookies.test.ts`

Чистая функция: разобрать HTTP-заголовок `Cookie` в `Record<string,string>`. Подключение — отдельно;
`server.ts` не трогать (сессии сейчас на Bearer-токене, cookie-парсер — самостоятельная утилита).

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseCookies(header: string | undefined): Result<Record<string, string>, ValidationError>;
```

## Требования (тестер проверяет их)
1. `undefined`/пустая строка/только пробелы → `ok({})`.
2. `'a=1; b=2'` → `ok({ a: '1', b: '2' })` (разделитель `;`, обрезка пробелов вокруг имени и значения).
3. Значение в двойных кавычках — кавычки снимаются: `'a="hello"'` → `ok({ a: 'hello' })`. Пустое значение допускается (`'a='` → `{ a: '' }`).
4. Сегмент без `=` (`'a=1; junk; b=2'`) — пропускается (cookie-парсинг снисходителен), результат `{ a:'1', b:'2' }`.
5. Пустое имя (`'=v'`) — пропускается.
6. Дубликат имени — **первое вхождение выигрывает** (последующие игнорируются, как в браузере).
7. **Защита от prototype-pollution:** ключ `__proto__`/`constructor` не должен загрязнять прототип — использовать `Object.defineProperty` или `Object.create(null)`.
8. Без `throw` — только `Result`. (Ошибок по сути нет: невалидные сегменты пропускаются; функция всегда `ok`.)

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `apps/api/src/cookies.ts` + тесты. `server.ts`, `session.ts` не трогать. Ветка `pair3/cookies`.
