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

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/session-ulid-from-core`
- **Прогон гейта:**
  - `npm run lint` (`eslint .`): 0 ошибок, 0 предупреждений (код 0)
  - `npm run typecheck` (`tsc --build`): 0 ошибок (код 0)
  - `npm test` (`vitest run`): 311 passed | 1 skipped, 13577 passed, 0 failures (код 0)
  - `npm run build` (`turbo run build`): 15 пакетов собраны успешно (код 0)
- **Проверки критериев задания:**
  - **К1 (apps/api/tests/session.test.ts):** Проверено, что в `apps/api/src/session.ts` полностью отсутствуют рукописная таблица Crockford Base32 (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`) и определение/упоминание `createUlid`. Добавлен тест на мутационную чувствительность (внедрение таблицы или `createUlid` гарантированно валит тест).
  - **К2 (apps/api/tests/session.test.ts):** Проверено, что `sessionId`, выдаваемый в `SessionService.issue`, валидируется функцией `isUlid` из `@krona/core`. Проверена монотонность: последовательные сессии, выданные внутри одной и той же миллисекунды, гарантированно различаются и строго монотонно возрастают (`sid1 < sid2`). Проверена серия из 5 последовательных вызовов на одной миллисекунде. Добавлен тест на мутацию (невалидный ULID или нарушение порядка роняют тест).
  - **К3 (tests/repeat-guard.ts & tests/guard-against-repeats.test.ts):** Символ `generateUlid` добавлен в `CONSOLIDATED_REGISTRY` сторожа повторов с каноническим домом `packages/core/src/ulid.ts`. Проверено живое хранилище (дубликатов нет), а также добавлена адресная мутационная проверка: появление второго определения `generateUlid` в любом другом файле репозитория немедленно роняет `checkRepeats()` / `guardAgainstRepeats()`.
- **Ролевая дисциплина и окружение:**
  - Тестировщик изменял исключительно файлы проверок (`apps/api/tests/session.test.ts`, `tests/repeat-guard.ts`, `tests/guard-against-repeats.test.ts`) и документацию в `agents/pair3/`. Код реализации `apps/api/src/**` не изменялся.
  - Соблюдено правило 5: нормализация путей к единому POSIX-виду через `toPosix` в одном месте на файл.
  - Соблюдено правило 6: изолированные проверки выполняются за миллисекунды без лишних внешних процессов и укладываются в бюджет vitest с огромным запасом.
- **Вердикт:**
  - Все критерии К1–К3 выполнены, гейт полностью зелёный. Задача перенесена в `agents/pair3/done/`.

