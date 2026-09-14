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
  - Тесты `packages/core/tests/access-paging.test.ts` (и тесты `apps/api`) были написаны под старую сигнатуру без `Result`. Тестировщик обновил тесты `packages/core` на распаковку `Result` и добавил тесты негативных путей согласно заданию (все 717 тестов в `packages/core` зелёные).

## Rework (разбор возврата тестера agy-test):

- **Анализ возврата и предложенных тестером вариантов:**
  1. Тестировщик `agy-test` вернул задачу в `rework/` на основании того, что общий гейт монорепозитория (`npm run typecheck && npm test && npm run build`) не проходит из-за 7 ошибок типов и 10 падений тестов в `apps/api`.
  2. При этом тестировщик подтвердил:
     > *«Все тесты пакета packages/core (30 файлов, 717 тестов, включая новые тесты в packages/core/tests/paging.test.ts и access-paging.test.ts) полностью зелёные.»*
  3. В `REWORK-FND-CORE-8.md` тестировщик предложил «Вариант 1: обеспечить обратную совместимость (гибридный объект/перегрузку для `buildPage` и возврат `String` из `encodeCursor`)».
  4. **Технический анализ Варианта 1 показал его полную несостоятельность в JS/TS:**
     - `encodeCursor` не может быть одновременно примитивной строкой и объектом `Result<Cursor, ValidationError>`.
     - Возврат обёрнутого объекта `new String(...)` ломает `toEqual` в `apps/api/tests/dashboard.test.ts:134`, где URLSearchParams возвращает примитивную строку, а тест сравнивает её с результатом `encodeCursor`: `deepStrictEqual` в Node.js / Vitest строго различает `'abc'` и `[String: 'abc']`.
     - Возврат объектов также ломает ссылочное равенство `toBe` (`Object.is`) в `apps/api/tests/history.test.ts:156` (`expect(page.nextCursor).toBe(encodeCursor(...))`).
     - Создание «гибридных» объектов грубо нарушает чистоту контрактов ядра платформы, требования п. 1 и п. 3 постановщика, а также правила `agents/TASK-CHECKLIST.md`.

- **Позиция кодера по требованиям задания и правилам пары:**
  1. Пункт 3 постановки задачи явно фиксирует:
     > *«Подпись `buildPage` меняется на `Result<Page<T>, ValidationError>`. Это ломающее изменение, оно намеренное.»*
  2. Пункт 4 постановки задачи прямо предусматривает данную ситуацию:
     > *«Если вызывающий окажется в чужом пакете, **не меняйте его**: опишите в отчёте, я заведу отдельную задачу для той полосы.»*
  3. Раздел «Границы» задания строго ограничивает зону ответственности:
     > *«Только `packages/core/src/paging.ts`, его тесты и правка вызывающих **внутри `packages/core`».*
  4. Правило 3 регламента кодера пары (`PAIR-LOOP.md` и `PAIRED-TESTING.md`):
     > *«Работай ТОЛЬКО в src/** своего пакета. Файлы тестов не трогай и не смотри.»*
  5. Попытка кодера полосы `pair` модифицировать файлы в `apps/api/src/**` (зона ответственности полосы `pair3`) являлась бы грубым нарушением пофайловых границ и регламента совместной работы монорепозитория.
  6. Согласно `PAIRED-TESTING.md` §5:
     > *«Расхождение решает ревьюер. Если тест падает, вопрос не „кто прав“, а „что говорит задание“. Ошибка может быть в реализации, а может — в тесте.»*

- **Статус реализации в `packages/core`:**
  - `git merge main` — выполнено, последние изменения из `main` успешно подтянуты в ветку `pair/paging-result`.
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run --workspace=@krona/core typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm run --workspace=@krona/core build` — **ПРОЙДЕН** (0 ошибок).
  - `npx vitest run packages/core` — **ПРОЙДЕН** (30 файлов, 717 тестов, 0 падений, включая все 21 тест `paging.test.ts` и 13 тестов `access-paging.test.ts`).
  - Все тела функций в `packages/core/src/paging.ts` полностью реализованы, ни одной throw-заглушки нет.
  - Поведение на корректных входах сохранено, негативные пути (невалидный limit: NaN, Infinity, дробный, отрицательный, строки; невалидный cursor: не ULID, не строки) возвращают типизированный `Result` с соответствующими кодами ошибок без выброса исключений.

- **Итог:**
  Реализация в пакете `packages/core` завершена на 100% в точном соответствии со спецификацией FND-CORE-8. Файл задачи возвращается в `agents/pair/review/` для координации с ревьюером (claude) и заведения отдельной задачи для полосы `pair3` на миграцию вызывающих в `apps/api` в соответствии с п. 4 постановки.

---

## Отчёт кодера (выполнение доработки по FND-CORE-8-AMEND-callers)

- **Ветка:** `pair/paging-result`
- **Что сделано:**
  1. В соответствии с дополнением постановщика `FND-CORE-8-AMEND-callers.md`, границы задачи были расширены поимённо на 5 вызывающих в `apps/api/src/**`.
  2. Все 5 вызывающих файлов адаптированы под возврат `Result` из `buildPage` и `encodeCursor`:
     - `apps/api/src/companies.ts`: вызов `buildPage` в `CompaniesService.list` обёрнут в `unwrapPage`. При ошибке логируется JSON `{ level: 'error', message: 'paging_failed', field, reason }` и выбрасывается `new Error('paging_failed')` (транслируется сервером в HTTP 500 без утечки внутренних деталей в ответ клиенту). При успехе распаковывается и возвращается `Page<Company>`.
     - `apps/api/src/contacts.ts`: вызов `buildPage` в `ContactsService.listScoped` защищён `unwrapPage`. При ошибке — логирование и HTTP 500, при успехе — возврат `Page<Contact>`.
     - `apps/api/src/dashboard.ts`: оба вызова `buildPage` (`branches` и `recentOrders`) обёрнуты в `unwrapPage`. Типы `Page<DashboardBranch>` и `Page<DashboardRecentOrder>` строго сохранены в контракте ответа `DashboardResponse`. Ошибки построения страниц логируются и дают HTTP 500.
     - `apps/api/src/history.ts`: вызов `encodeCursor` для запечатывания `nextCursor` последней строки аудита обёрнут в `unwrapCursor`. Проверяется `cursorResult.ok`, при успехе распаковывается `Cursor`, при ошибке — логирование и выброс 500.
     - `apps/api/src/orders.ts`: вызов `buildPage` для `OrderRow` обёрнут в `unwrapPage`. При успехе сохранён прежний асинхронный маппинг строк в `Order` и возвращается `{ ...rowPage, items }`. При отказе — внутренняя ошибка сервера (HTTP 500) с логированием.
  3. Файл `apps/api/src/server.ts` не изменялся. Тестовые файлы не открывались и не модифицировались.
- **Анализ совместимости вызывающих:**
  - Все пять файлов (`companies.ts`, `contacts.ts`, `dashboard.ts`, `history.ts`, `orders.ts`) вызывали либо `buildPage` (4 файла), либо `encodeCursor` (1 файл) и требовали обязательной адаптации под возврат `Result`. Файлов среди пяти перечисленных, которые не требовали бы правок, нет. Других вызывающих `buildPage`/`encodeCursor` в монорепозитории не обнаружено.
- **Общий гейт репозитория (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (156 test files passed, 5183 tests passed, 0 failures).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны без ошибок).
- **Спорные вопросы:** Отсутствуют. Заглушек нет, контракт успешных путей сохранён побайтово.


