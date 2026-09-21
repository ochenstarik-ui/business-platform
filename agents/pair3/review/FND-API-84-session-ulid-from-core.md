# FND-API-84 — у сессии свой генератор ULID: заменить на ядро

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/session-ulid-from-core`.

## Что случилось

Пункт плана У-4: в проекте несколько генераторов идентификаторов с разными свойствами под одним
именем. Один из них — в `apps/api/src/session.ts`:

- строка 17: своя таблица `ULID_ALPHABET`;
- строки 59–72: свои `encodeBase32` и `createUlid(now)` — идентификатор сессии (строка 137);
- строка 18: свой образец `ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/`, по нему проверяются
  `sid`, `sub`, `tid`, `uid` (строки 92–111 и 429).

В ядре есть настоящий: `generateUlid(now)` и `isUlid(value)` в `packages/core/src/ulid.ts`,
вывезены через `@krona/core`. Он монотонный внутри одной миллисекунды: две сессии, выданные в
одну миллисекунду, идут по возрастанию. Свой генератор сессии этого не обещает.

## Что сделать

1. В `session.ts` идентификатор сессии выдавать через `generateUlid(now)` из `@krona/core`.
2. Удалить `ULID_ALPHABET`, `encodeBase32`, `createUlid`.
3. `randomBytes` остаётся — он нужен секрету и одноразовому числу (строки 315, 317).

**Не трогать:** `deterministicUlid` в `apps/api/src/db/bootstrap-plan.ts` — он нарочно выводит
одинаковый идентификатор роли из арендатора при повторном наполнении; это другая вещь, не
повтор. Не трогать и `generate_ulid()` в миграциях — это отдельный шаг У-4. И не трогать
`ULID_PATTERN` — образцы формы живут ещё в `server.ts`, `transaction.ts`, `bootstrap-plan.ts`,
их сведение — отдельная задача; здесь только генератор.

## Критерий (для тестировщика)

- К1. В `apps/api/src/session.ts` нет своей таблицы Crockford и своей функции кодирования:
  проверка читает файл и падает, если там есть строка `0123456789ABCDEFGHJKMNPQRSTVWXYZ`
  или определение `createUlid`.
- К2. Идентификатор выданной сессии проходит `isUlid` ядра, и две сессии, выданные в одну
  миллисекунду, различаются и идут по возрастанию.
- К3. `generateUlid` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
  `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/ulid.ts`: второе определение
  `generateUlid` где-либо ещё — отказ.
- Весь прогон зелёный, eslint по всему хранилищу чистый.

— ревьюер

## Отчёт кодера (agy-codex)

- **Ветка:** `pair3/session-ulid-from-core`
- **Что сделано:**
  1. В `apps/api/src/session.ts` подключён `generateUlid` из `@krona/core`.
  2. Генерация `sessionId` в `SessionService.issue` переведена на `generateUlid(now)`.
  3. Удалены рукописные `ULID_ALPHABET`, `encodeBase32` и `createUlid`.
  4. Сохранены `randomBytes` (для секрета и nonce) и `ULID_PATTERN`.
  5. Не затронуты `deterministicUlid` в `bootstrap-plan.ts` и `generate_ulid()` в миграциях.
- **Что спорно:**
  - Ничего спорного нет. Генерация идентификатора сессии теперь использует каноническую реализацию ядра `@krona/core`, обеспечивающую валидность по `isUlid` и монотонность внутри миллисекунды.
- **Локальные проверки:**
  - `npm run typecheck` (`tsc --build`): 0 ошибок
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений
  - `npm test`: 311 test files passed, 1 skipped, 13571 passed, 0 failures
  - `npm run build` (`turbo run build`): все 15 пакетов собраны успешно
