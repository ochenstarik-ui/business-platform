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

## Отчёт о выполнении (кодер agy2-codex)

- **Ветка:** `pair2/redis-url`
- **Файлы:**
  - `packages/config/src/redis-url.ts`
  - `packages/config/src/index.ts`

- **Выполнено:**
  1. **Сигнатура и публикация поверхности (первый коммит `215e6e9`):**
     - Опубликованы интерфейс `RedisUrlParts` (`scheme`, `host`, `port`, `db?`, `username?`, `params`) и сигнатура функции `parseRedisUrl(url: string): Result<RedisUrlParts, ValidationError>`.
     - Реэкспорт добавлен строго в server-only точку входа `packages/config/src/index.ts` (без добавления в `index.browser.ts`, сохраняя изоляцию браузерного бандла).
     - Поверхность запушена в `origin/pair2/redis-url` как сигнал тестировщику.
  2. **Реализация `parseRedisUrl` по спецификации (коммит `64e8de2`):**
     - Поддержка схем `redis://` и `rediss://` (регистронезависимо), остальные схемы возвращают `ValidationError` с `{ field: 'scheme', reason: 'invalid_scheme' }`.
     - Разбор хоста и порта: обязательный непустой хост; порт по умолчанию `6379`; строгая валидация порта `1..65535` (`ValidationError` с `{ field: 'port', reason: 'invalid_port' }`).
     - Поддержка IPv6-адресов в скобках (`[::1]`) с проверкой закрывающей скобки и порта после скобок.
     - Индекс БД (`db`): извлечение из сегмента пути (`/0`, `/15`); если путь опущен или `/` — `db` остаётся `undefined`. Нецелые, отрицательные или некорректные сегменты пути (`/-1`, `/abc`, `/1.5`, `/0/1`) возвращают `ValidationError` с `{ field: 'db', reason: 'invalid_db' }`.
     - Извлечение имени пользователя (`username`): извлекается ACL-пользователь (в т.ч. при отсутствии пароля или при синтаксисе `user:pass`). При `redis://:pass@host` или `redis://@host` имя пользователя `undefined`.
     - Query-параметры (`params`): парсинг в `Record<string, string>` с декодированием percent-encoding.
  3. **Безопасность и защита от утечки паролей:**
     - Пароль полностью отсекается на этапе разбора authority и гарантированно не попадает ни в `RedisUrlParts`, ни в `ValidationError`.
     - Из query-параметров фильтруются любые вариации секретов (`password`, `pass`, `pwd` регистронезависимо).
     - Ошибки `ValidationError` содержат только технические коды `{ field, reason }` без отражения входного URL или его частей.
     - Неэкранированные спецсимволы в пароле (`#`, `@`, `:`, `?`) корректно изолируются в authority до разбора хоста и пути.
  4. **Инварианты и чистота:**
     - Детерминированная чистая функция без побочных эффектов, без `throw`, без зависимости от локали или системного времени.
     - `Number()` используется строго для порта и индекса БД (денежные операции отсутствуют).
  5. **Оркестрация и верификация:**
     - Черновик подготовлен Flash (high); аудит граничных условий, инвариантов и чистоты выполнен Gemini Pro (high).
     - Все тесты и гейты пройдены локально:
       - `npm run lint` — 0 ошибок.
       - `npm run typecheck` — 0 ошибок.
       - `npm test` — 73 тест-файла, 1246 тестов успешно пройдены (0 фейлов).
       - `npm run build` — 15 пакетов собраны успешно (включая Vite-бандл `apps/admin`).
     - Соблюдены границы: кодер не трогал `tests/**`, `database-url.ts`, `env-typed.ts`, `index.browser.ts`.

- **Спорные моменты:**
  - Отсутствуют. Поведение строго согласовано со спецификацией CFG-5 и паттерном CFG-4 (`parseDatabaseUrl`).

## Отчёт о приёмке (тестировщик agy2-test)

- **Ветка:** `pair2/redis-url`
- **Тесты:** `packages/config/tests/redis-url.test.ts` (29 тестов, все требования спецификации CFG-5 покрыты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (74 test files passed, 1275 passed, 0 failed, 1 skipped).
    - `packages/config/tests/redis-url.test.ts` — 29/29 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Границы:** Кодер изменял только `packages/config/src/**`, тестер — `packages/config/tests/**`. Заглушки отсутствуют.
- **Статус:** Всё зелёное. Перенесено в `agents/pair2/done/`.
