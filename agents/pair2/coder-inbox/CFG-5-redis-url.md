# CFG-5 — parseRedisUrl: безопасный разбор REDIS_URL

> Полоса `pair2`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/config`
- **Новый файл:** `packages/config/src/redis-url.ts`
- **Тесты:** `packages/config/tests/redis-url.test.ts`

Чистая функция разбора и валидации URL подключения к Redis (нужен для BullMQ —
`jobs.primary = bullmq` поверх Redis). По образцу уже принятого `parseDatabaseUrl`
(`packages/config/src/database-url.ts`): те же принципы безопасности и стиль `Result`.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface RedisUrlParts {
  scheme: string;        // redis | rediss
  host: string;
  port: number;          // по умолчанию 6379
  db?: number;           // индекс БД из пути (/0, /1, ...), если задан
  username?: string;     // ACL-пользователь, если задан
  // пароль НЕ включать в структуру результата (секрет)
  params: Record<string, string>;
}

export function parseRedisUrl(url: string): Result<RedisUrlParts, ValidationError>;
```

## Требования (тестер проверяет их)
1. Схемы `redis://` и `rediss://` — OK; прочие → `ValidationError { field:'scheme', reason:'invalid_scheme' }`.
2. Хост обязателен; порт по умолчанию `6379`; невалидный порт → `ValidationError` (reason `invalid_port`).
3. Индекс БД из пути (`/0`, `/15`) — необязателен; нецелый/отрицательный → `ValidationError` (reason `invalid_db`).
4. **Безопасность (как в CFG-4):** пароль НИКОГДА не попадает ни в `RedisUrlParts`, ни в `ValidationError`, ни в `params`
   (query-ключи `password`/`pass` вырезаются). Тест обязан проверить отсутствие секрета в результате и в ошибке.
5. Только коды `{ field, reason }` в ошибке — без отражения самого URL/ввода.
6. `Number()` допускается только для порта и индекса БД (не деньги). Без `throw` — только `Result`.

## Важно: server-only модуль
`redis-url` — серверный (как `database-url`), тянет `@krona/core`. Экспортировать его
**только из `packages/config/src/index.ts`**, и **НЕ добавлять в `packages/config/src/index.browser.ts`**
(browser-точка входа не должна тянуть server-код в vite-бандл — иначе `npm run build` покраснеет).

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные (в т.ч. сборка `apps/admin`).
**Реализуй тело полностью** (не заглушку): тестер проверяет реальное поведение и отсутствие утечки секрета.

## Границы
Только `packages/config/src/redis-url.ts` (+ строка экспорта в `index.ts`) и тесты.
`database-url.ts`, `env-typed.ts`, `index.browser.ts` не трогать.
Ветка `pair2/redis-url`.
