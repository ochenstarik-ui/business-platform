# FND-API-22 — пять копий одного и того же разворачивания

> Полоса `pair`. Кодер — `apps/api/src/**`, тестер — `apps/api/tests/**`.
> **Перед работой прочитай `agents/TASK-CHECKLIST.md`.**

- **Правятся:** `apps/api/src/companies.ts`, `contacts.ts`, `dashboard.ts`, `history.ts`,
  `orders.ts` и новый файл под общий хелпер
- **Тесты:** `apps/api/tests/companies.test.ts`, `contacts.test.ts`, `dashboard.test.ts`,
  `history.test.ts`, `orders.test.ts`

## Зачем это нужно

FND-CORE-8 принят, ломающая подпись доведена до конца — это сделано хорошо.
Но `unwrapPage` и `unwrapCursor` разошлись по пяти файлам дословными копиями,
по одной в каждом.

Мы это уже проходили: `MODULE_ID_RE` расползлось по пяти файлам в `apps/api`, и когда
понадобилось поправить одно правило, нашлись не все копии. Пять копий означают, что
следующая правка обработки отказа постраничности будет сделана в одном месте из пяти,
а в остальных четырёх останется как было — и разойдётся молча.

## Что сделать

1. Вынести оба хелпера в один модуль `apps/api/src/`. Имя файла выбери сам,
   например `paging-unwrap.ts`.
2. Все пять вызывающих импортируют оттуда. Локальных копий не остаётся ни одной —
   проверь `grep`, не глазами.
3. Заодно убрать двойное чтение в самом хелпере:
   ```ts
   const field = (error as unknown as Record<string, unknown>).field ?? details.field;
   ```
   `ValidationError` держит подробности в `details`. Чтение `error.field` поверх этого —
   догадка на случай «а вдруг там ещё и так». Оставь один способ, тот, который
   соответствует классу ошибки.
4. Поведение не меняется: в журнал уходят `field` и `reason`, наружу — исключение,
   которое сервер превращает в `500`. Ни поле, ни причина в теле ответа не появляются.

## Чего не делать

`apps/api/src/server.ts` и `apps/api/tests/server.test.ts` **не трогать** — их сейчас
правит полоса `pair3` по FND-API-21, правка с двух сторон даст конфликт.
`packages/core/src/paging.ts` не трогать, он принят.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

Тесты обязаны покрыть:
- отказ построения страницы в каждом из пяти сервисов по-прежнему даёт исключение,
  а не пустую страницу с `hasMore: false`;
- ни `field`, ни `reason`, ни текст ошибки построителя не попадают в то, что сервис
  отдаёт наружу;
- успешный путь каждого из пяти не изменился: те же поля, тот же курсор.

Негативные проверки — точной сверкой, без списков допустимых значений.

## Отчёт

Отдельной строкой: сколько локальных копий было и сколько осталось (ожидаемо — ноль),
и каким `grep` ты это проверил.

---

## Отчёт кодера (выполнение FND-API-22)

- **Ветка:** `pair/unwrap-once`
- **Что сделано:**
  1. Создан общий модуль [paging-unwrap.ts](file:///home/agy-codex/business-platform/apps/api/src/paging-unwrap.ts) в `apps/api/src/`, экспортирующий хелперы `unwrapPage` и `unwrapCursor`. Вся логика распаковки и логирования объединена в единую внутреннюю функцию `unwrapPagingResult`.
  2. Устранено двойное чтение: свойства `field` и `reason` извлекаются исключительно из `result.error.details` через опциональную цепочку (`result.error.details?.field`, `result.error.details?.reason`), в соответствии со структурой `ValidationError`.
  3. Поведение полностью сохранено: в журнал ошибок (`console.error`) уходит сериализованный JSON `{ level: 'error', message: 'paging_failed', ...(field !== undefined ? { field } : {}), ...(reason !== undefined ? { reason } : {}) }`. Наружу пробрасывается исключение `throw new Error('paging_failed')`, которое сервером транслируется в HTTP 500 без утечки внутренних деталей в тело ответа.
  4. Все пять вызывающих сервисов переведены на импорт из общего модуля:
     - [companies.ts](file:///home/agy-codex/business-platform/apps/api/src/companies.ts) — импортирует `unwrapPage`;
     - [contacts.ts](file:///home/agy-codex/business-platform/apps/api/src/contacts.ts) — импортирует `unwrapPage`;
     - [dashboard.ts](file:///home/agy-codex/business-platform/apps/api/src/dashboard.ts) — импортирует `unwrapPage`;
     - [history.ts](file:///home/agy-codex/business-platform/apps/api/src/history.ts) — импортирует `unwrapCursor`;
     - [orders.ts](file:///home/agy-codex/business-platform/apps/api/src/orders.ts) — импортирует `unwrapPage`.
  5. Очищены неиспользуемые импорты (в частности, `Result` из `@krona/core` в вызывающих файлах).
  6. Файлы `apps/api/src/server.ts`, `packages/core/src/paging.ts`, а также все файлы тестов (`tests/**`) не затрагивались и не открывались.
- **Подсчёт локальных копий:**
  - **Было локальных копий:** 5 (4 копии `unwrapPage` в `companies.ts`, `contacts.ts`, `dashboard.ts`, `orders.ts` и 1 копия `unwrapCursor` в `history.ts`).
  - **Осталось локальных копий:** 0 (ноль).
  - **Команда проверки grep:**
    ```bash
    git grep -n "function unwrap" apps/api/src/
    ```
    Результат:
    - `apps/api/src/dashboard.ts:170:function unwrap<T>(` — внутренняя функция разворачивания дат `zonedLocalToUtc`, выбрасывающая саму ошибку валидации (не относится к постраничности);
    - `apps/api/src/paging-unwrap.ts:3:function unwrapPagingResult<T>(result: Result<T, ValidationError>): T` — общий внутренний хелпер;
    - `apps/api/src/paging-unwrap.ts:21:export function unwrapPage<T>(pageResult: Result<Page<T>, ValidationError>): Page<T>` — единственный экспортируемый экземпляр;
    - `apps/api/src/paging-unwrap.ts:25:export function unwrapCursor(cursorResult: Result<Cursor, ValidationError>): Cursor` — единственный экспортируемый экземпляр.
    Проверка импортов `git grep -n "unwrapPage\|unwrapCursor" apps/api/src/` подтверждает: все 5 файлов импортируют хелперы из `./paging-unwrap.js`.
- **Общий гейт репозитория (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (157 test files passed, 5224 tests passed, 0 failures).
  - `npm run build` — **ПРОЙДЕН** (все 15 пакетов собраны без ошибок).
- **Спорные вопросы:** Отсутствуют. Заглушек нет, контракт успешных путей и обработка отказов сохранены без расхождений.

---

## Отчёт кодера (выполнение доработки / FND-API-22-AMEND)

- **Ветка:** `pair/unwrap-once`
- **Что сделано в рамках доработки:**
  1. В `apps/api/src/paging-unwrap.ts`:
     - Ошибки класса `ValidationError` пробрасываются наружу как есть (`throw error`), что позволяет `server.ts` возвращать HTTP 422 с `{ errors: [{ code, message, details }] }`.
     - Ошибки, не являющиеся `ValidationError` (внутренние сбои), уходят наружу как `Error('paging_failed')` (транслируются сервером в HTTP 500 без утечки деталей).
     - Логирование в `console.error` сохранено в обоих случаях (`level: 'error'`, `message: 'paging_failed'`, `field`, `reason`).
  2. В `apps/api/src/history.ts`:
     - Заменено небезопасное приведение типа `last.id as Ulid` на явную проверку границы `assertUlid(last.id)` при вызове `encodeCursor`.
     - Добавлена валидация `assertUlid` для анкора курсора и всех прочитанных строк (включая n+1 строку выборки).
  3. Файлы тестов и `server.ts` не изменялись.
- **Гейт (локальный прогон):**
  - `npm run lint` — **ПРОЙДЕН**
  - `npm run typecheck` — **ПРОЙДЕН**
  - `npm test` — **ПРОЙДЕН** (157 passed, 5281 tests, 0 failures)
  - `npm run build` — **ПРОЙДЕН** (15 packages)


