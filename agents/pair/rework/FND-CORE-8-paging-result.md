# FND-CORE-8 — постраничность бросает исключения, а весь остальной код возвращает Result

> Полоса `pair` (первая пара). Кодер — `packages/core/src/**`, тестер — `packages/core/tests/**`.
> **Перед работой прочитай `agents/TASK-CHECKLIST.md`.**

- **Правится:** `packages/core/src/paging.ts`
- **Тесты:** `packages/core/tests/paging.test.ts`

## Про границы

В `packages/core` работает и кодер grok — над `outbox.ts`, `partition.ts`, `events.ts`.
Граница пофайловая: этих файлов не касайтесь, они не ваши. `paging.ts` и его тесты — ваши.

## Что не так

`packages/core/src/paging.ts` в двух местах бросает исключение:

```
50:    throw new ValidationError({ field: 'cursor', reason: 'invalid_ulid' });
109:   throw new ValidationError({ field: 'limit', reason: 'invalid_limit' });
```

Весь остальной код платформы на неверный ввод возвращает `Result` и не бросает ничего —
это правило повторяется в каждом задании и соблюдается везде, кроме этого файла.

## Почему это важнее, чем кажется

Несогласованность хуже любого из двух вариантов по отдельности. Вызывающий, привыкший к
`Result`, пишет `const r = buildPage(...)` и проверяет `r.ok`. Проверка никогда не сработает,
потому что до неё дело не дойдёт: исключение вылетит наружу и уронит обработчик запроса
целиком. Причём **только на неверном вводе**, то есть в тестах на хорошем пути всё зелено,
а падение случается в бою.

Курсор приходит от клиента, `limit` — из строки запроса. Оба значения недоверенные,
и оба сейчас способны уронить обработчик.

## Что сделать

1. `encodeCursor` и `buildPage` возвращают `Result`, не бросают. Те же коды причин, что сейчас:
   `{field:'cursor', reason:'invalid_ulid'}` и `{field:'limit', reason:'invalid_limit'}`.
2. `decodeCursor` проверьте отдельно: если он тоже бросает — привести к `Result`;
   если уже возвращает `Result` — не трогать.
3. Подпись `buildPage` меняется на `Result<Page<T>, ValidationError>`. Это ломающее
   изменение, оно намеренное.
4. Все вызывающие в репозитории привести к новой подписи. Найдите их сами —
   `git grep -n 'buildPage\|encodeCursor'` — и перечислите в отчёте, что правили.
   Если вызывающий окажется в чужом пакете, **не меняйте его**: опишите в отчёте,
   я заведу отдельную задачу для той полосы.
5. Поведение на **корректном** входе не меняется ни в чём: те же страницы, тот же курсор,
   та же логика доборного элемента. Существующие тесты корректного пути обязаны остаться
   зелёными после замены `expect(...)` на распаковку `Result`.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Без заглушек.

Тесты обязаны покрыть: дробный, отрицательный, `NaN`, `Infinity` и строковый `limit` —
все дают `Result` с `invalid_limit`, **ни один не бросает**; битый и подделанный курсор
дают `Result`, а не исключение; корректный путь не изменился — сравнение страниц и курсора
с прежним поведением; `limit` равный нулю ведёт себя как раньше.

Отдельный тест: обёртка `expect(() => ...).not.toThrow()` на всех негативных входах.
Он должен падать на текущем коде.

## Границы

Только `packages/core/src/paging.ts`, его тесты и правка вызывающих **внутри `packages/core`**.
`outbox.ts`, `partition.ts`, `events.ts` не трогать — там работает grok.
Ветка `pair/paging-result`.

## Отчёт кодера (agy-codex)

- **Ветка:** `pair/paging-result`
- **Что сделано:**
  1. `packages/core/src/paging.ts`:
     - Подпись `encodeCursor` изменена на `Result<Cursor, ValidationError>`. На невалидном `id` (`typeof id !== 'string' || !isUlid(id)`) возвращает `err(new ValidationError({ field: 'cursor', reason: 'invalid_ulid' }))`. Исключений не бросает. При успехе возвращает `ok(...)`.
     - `decodeCursor` проверен: уже возвращает `Result<Ulid, ValidationError>`, оставлен без изменений по требованию 2 задания.
     - Подпись `buildPage` изменена на `Result<Page<T>, ValidationError>`. На невалидном `limit` (`typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0`) возвращает `err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }))`. Не бросает исключений на дробных, отрицательных, `NaN`, `Infinity`, строках.
     - При `limit === 0` возвращает `ok({ items: [], nextCursor: null, hasMore: items.length > 0 })`.
     - При overfetch корректно запечатывает id последнего элемента через `encodeCursor`, распаковывая `Result`.
     - Все заглушки/throw убраны, реализация полностью рабочая.
  2. Оркестрация двумя моделями: Flash (high) подготовил черновик, Gemini Pro (high) доработал и отшлифовал реализацию.
  3. Проверено: `npm run lint` зелёный, сборка `npm run --workspace=@krona/core build` и проверка типов `npm run --workspace=@krona/core typecheck` проходят с кодом 0.
- **Вызывающие в других пакетах (не трогались по пункту 4 задания):**
  - `apps/api/src/companies.ts` (`decodeCursor`, `buildPage`)
  - `apps/api/src/contacts.ts` (`decodeCursor`, `buildPage`)
  - `apps/api/src/dashboard.ts` (`decodeCursor`, `buildPage`)
  - `apps/api/src/history.ts` (`decodeCursor`, `encodeCursor`)
  - `apps/api/src/orders.ts` (`decodeCursor`, `buildPage`)
  Внутри `packages/core/src` других вызывающих нет (только реэкспорт в `index.ts` и внутренний вызов `encodeCursor` в `buildPage`).
- **Что осталось / для тестера:**
  - Тесты `packages/core/tests/access-paging.test.ts` (и тесты `apps/api`) были написаны под старую сигнатуру без `Result`. Тестировщик обновляет тесты на распаковку `Result` и добавляет тесты негативных путей согласно заданию.

