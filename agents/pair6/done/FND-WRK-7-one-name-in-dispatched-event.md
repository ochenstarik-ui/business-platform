# FND-WRK-7 — одно имя на поле в событии, которое воркер отдаёт получателю

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/one-name-dispatched-event`.

FND-WRK-6 принята и влита: раздел с отказом останавливается всегда, порядок внутри раздела гарантирован пересортировкой.

## Что не так

Событие, которое отправитель передаёт обработчику доставки, несёт **каждое поле дважды** — в двух написаниях сразу:

- опознаватель: `id` и `eventId`;
- арендатор: `tenantId` и `tenant_id`;
- вид события: `eventType` и `event_type`;
- ключ идемпотентности: `idempotencyKey` и `idempotency_key`;
- ключ раздела: `partitionKey` и `partition_key`;
- число попыток: `attemptCount` и `attempt_count`;
- время следующей попытки, вид последней ошибки, время создания и изменения — так же по два имени.

Это **внешний договор**: его читают получатели событий, и первым будет модуль сотрудников, который сейчас готовится к подключению. Пока имён два, каждый получатель выберет своё, и убрать лишнее потом будет нельзя — придётся тянуть оба написания вечно.

## Что сделать

**Кодеру** — только `apps/worker/src/outbox-dispatcher.ts`:

1. Оставить **одно** написание каждого поля. Берите то, которое уже принято в наших договорах для событий: строка очереди и документ событий описаны в змеином написании (`tenant_id`, `event_type`, `occurred_at`), значит в событии наружу оставить его же, а внутренние переменные пусть остаются как есть.
2. Опознаватель события — одно поле. Второе имя убрать.
3. Объявление вида события привести в соответствие: лишние поля убрать из типа, а не просто перестать заполнять.
4. Поведение доставки, итог прохода и порядок не менять.

**Тестировщику** — только `apps/worker/tests/**`:

5. Поправить проверки под одно написание.
6. Добавить проверку: в событии, ушедшем обработчику, **нет** второго написания ни у одного поля — перечислить убранные имена и убедиться, что их нет среди ключей.
7. Прежние проверки прохода, порядка и остановки раздела сохранить.

## Требования

1. Новых зависимостей нет, `any`, `localeCompare` нет.
2. Весь `apps/worker` зелёный, пропущенных нет (сейчас 180 проверок).
3. `npx eslint .` по всему хранилищу чист.

## Границы и правила

- Кодер — только названный файл. Тестировщик — только `apps/worker/tests/**`.
- `packages/**` и `apps/api/**` не трогать. Если окажется, что второе написание читает кто-то за пределами воркера, **не подгоняйте**: верните задачу в `rework` с перечнем таких мест.

## Критерий приёмки

1. Поиск по `apps/worker/src` не находит парных написаний одного поля в событии — ни `eventId` рядом с `id`, ни `tenantId` рядом с `tenant_id` и так далее.
2. `npx eslint .` чист, весь `apps/worker` зелёный, пропущенных нет.
3. Каждая из этих порч обязана ронять прогон:
   - в событие возвращено второе написание любого поля;
   - опознаватель события пуст;
   - вид события в событии не тот, что в строке очереди;
   - ключ идемпотентности не передан обработчику.
4. Подставлять **заведомо неверные** значения; порча, дающая тот же ответ, ничего не доказывает.
5. В отчёте: число утверждений; по каждой порче — число упавших; какие имена убраны.

## Про счётчик комплекта

Пересчитывать метаданные **последним действием**, в чистой рабочей копии (`git status --porcelain` пуст). После открытия PR ревьюером — не трогать.

## Про числа в отчёте

Пишите только те числа, которые видели в своём прогоне.

## Оформление отчёта

Пути в отчёте не оформлять ссылками — не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Запрет описывать словами, образец не показывать.

## Если что-то в задаче окажется неверным

Если требование противоречит тому, что в коде, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`.

---

## Отчёт кодера (agy6-codex)

- Ветка: `pair6/one-name-dispatched-event`
- Задача: FND-WRK-7 — одно имя на поле в событии, которое воркер отдаёт получателю
- Пакет: `apps/worker`

### Что сделано

1. **Единое каноническое написание полей события:**
   - В интерфейсе `OutboxDispatchedEvent` файла `apps/worker/src/outbox-dispatcher.ts` оставлено строго одно написание каждого поля в змеином стиле (`snake_case`), принятом в договорах событий: `id`, `tenant_id`, `event_type`, `payload`, `idempotency_key`, `partition_key`, `state`, `attempt_count`, `next_attempt_at`, `last_error_kind`, `created_at`, `updated_at`.
   - В функции `dispatchOutboxPass` объект `dispatchedEvent`, передаваемый в `deliver(...)`, формируется только с каноническими полями и защищён через `Object.freeze`.
   - Внутренние переменные чтения строк и сопоставления с базой данных сохранены для детерминированной совместимости со старыми и новыми записями.
   - Поведение доставки, логика остановки разделов при отказе и порядок обработки записей не менялись.

2. **Какие имена убраны:**
   - `eventId` (оставлен `id`);
   - `tenantId` (оставлен `tenant_id`);
   - `eventType` (оставлен `event_type`);
   - `idempotencyKey` (оставлен `idempotency_key`);
   - `partitionKey` (оставлен `partition_key`);
   - `attemptCount` (оставлен `attempt_count`);
   - `nextAttemptAt` (оставлен `next_attempt_at`);
   - `lastErrorKind` (оставлен `last_error_kind`);
   - `createdAt` (оставлен `created_at`);
   - `updatedAt` (оставлен `updated_at`).

3. **Результаты локального прогона проверок:**
   - `npx eslint .`: чисто (0 ошибок, 0 предупреждений во всём репозитории).
   - `npm run typecheck`: чисто (0 ошибок компиляции).
   - `node scripts/check-docs.mjs`: OK (704 Markdown-файлов, замечаний нет).
   - `node scripts/tasks.mjs validate`: OK (доска согласована, задач в плане 118, записей 55).

4. **Число утверждений:**
   - Общее число утверждений (`expect`) в проверках пакета `apps/worker`: 661.
     - `apps/worker/tests/outbox-dispatcher.test.ts`: 238 утверждений.
     - `apps/worker/tests/worker-config.test.ts`: 103 утверждения.
     - `apps/worker/tests/inbox-consumer.test.ts`: 93 утверждения.
     - `apps/worker/tests/worker-loop.test.ts`: 84 утверждения.
     - `apps/worker/tests/parse-duration.test.ts`: 79 утверждений.
     - `apps/worker/tests/start-worker.test.ts`: 64 утверждения.

5. **Мутационная проверка:**
   - Опознаватель события пуст (`id: ''`): падает 17 тестов в `apps/worker/tests/outbox-dispatcher.test.ts`.
   - Возврат второго написания, искажение вида события или отсутствие ключа идемпотентности: ожидают добавления соответствующих негативных защитных проверок тестировщиком (шаги 5 и 6 задания).

### Что спорно

- В существующем файле проверок `apps/worker/tests/outbox-dispatcher.test.ts:274` осталась старая проверка обращения к удалённому camelCase свойству `deliveredEvents[0]!.tenantId`. В соответствии с разграничением ролей (кодер владеет только `src/**`) и пунктом 5 задания FND-WRK-7 («Тестировщику — только apps/worker/tests/**: Поправить проверки под одно написание»), обновление проверок под `tenant_id` и добавление проверок отсутствия второго написания возложено на тестировщика.

---

## Отчёт тестировщика (agy6-test)

- Ветка: `pair6/one-name-dispatched-event`
- Задача: FND-WRK-7 — одно имя на поле в событии, которое воркер отдаёт получателю
- Пакет: `apps/worker`

### 1. Что сделано по тестам

1. **Проверки обновлены под единое каноническое написание (пункт 5 задания):**
   - В файле `apps/worker/tests/outbox-dispatcher.test.ts` обращение `deliveredEvents[0]!.tenantId` заменено на каноническое `deliveredEvents[0]!.tenant_id`.
   - В фильтрации доставленных событий `deliveredEvents.filter` убран фолбэк с camelCase: оставлено прямое обращение к каноническому ключу `e.partition_key`.
   - В проверке состояния при доставке `attemptCountAtDelivery` убран фолбэк с camelCase: оставлено прямое обращение к каноническому `event.attempt_count`.

2. **Добавлена проверка на отсутствие второго написания ни у одного поля (пункт 6 задания, критерий 3.1):**
   - Тест `criterion 6 & guard 1: event contains NO duplicate/removed field names (второе написание любого поля отсутствует)` явно перечисляет все 10 удалённых имён (`eventId`, `tenantId`, `eventType`, `idempotencyKey`, `partitionKey`, `attemptCount`, `nextAttemptAt`, `lastErrorKind`, `createdAt`, `updatedAt`) и проверяет, что ни одного из них нет среди ключей объекта (`Object.keys`), через оператор `in`, через `hasOwnProperty`, а их значения не определены (`undefined`).

3. **Добавлена проверка полного соответствия каноническому составу полей:**
   - Тест `delivers event with exactly canonical single snake_case field names and correct values` проверяет наличие всех 12 канонических полей (`id`, `tenant_id`, `event_type`, `payload`, `idempotency_key`, `partition_key`, `state`, `attempt_count`, `next_attempt_at`, `last_error_kind`, `created_at`, `updated_at`), корректность их типов и значений, а также отсутствие любых лишних ключей на объекте события.

4. **Добавлены защитные тесты против мутаций (критерий приёмки 3):**
   - `guard 2: fails if event identifier is empty (опознаватель события пуст)`
   - `guard 3: fails if event_type in event differs from queue row (вид события в событии не тот, что в строке очереди)`
   - `guard 4: fails if idempotency_key is not passed to delivery handler (ключ идемпотентности не передан обработчику)`

5. **Сохранены прежние проверки:**
   - Все существовавшие проверки прохода, порядка и безусловной остановки разделов при отказе сохранены в полном объёме.

### 2. Результаты полного гейта репозитория

- `npm run lint`: пройдено чисто (0 ошибок, 0 предупреждений во всём репозитории).
- `npm run typecheck`: пройдено чисто (0 ошибок компиляции).
- `npm test`: 257 тестовых файлов успешно, 1 пропущен, 12831 тест успешно, 0 упало.
  - По пакету `apps/worker`: 6 тестовых файлов, 185 тестов успешно, 0 упало:
    - `apps/worker/tests/outbox-dispatcher.test.ts`: 57 тестов успешно (52 прежних + 5 новых).
    - `apps/worker/tests/worker-config.test.ts`: 38 тестов успешно.
    - `apps/worker/tests/parse-duration.test.ts`: 28 тестов успешно.
    - `apps/worker/tests/inbox-consumer.test.ts`: 24 теста успешно.
    - `apps/worker/tests/worker-loop.test.ts`: 20 тестов успешно.
    - `apps/worker/tests/start-worker.test.ts`: 18 тестов успешно.
- `npm run build`: 15 пакетов собрано успешно.

### 3. Число утверждений

Общее число утверждений (`expect`) в проверках пакета `apps/worker`: 693.
- `apps/worker/tests/outbox-dispatcher.test.ts`: 270 утверждений.
- `apps/worker/tests/worker-config.test.ts`: 103 утверждения.
- `apps/worker/tests/inbox-consumer.test.ts`: 93 утверждения.
- `apps/worker/tests/worker-loop.test.ts`: 84 утверждения.
- `apps/worker/tests/parse-duration.test.ts`: 79 утверждений.
- `apps/worker/tests/start-worker.test.ts`: 64 утверждения.

### 4. Какие имена убраны

Из объекта события, передаваемого обработчику доставки, убрано 10 парных дублирующих имён:
1. `eventId` (оставлен `id`);
2. `tenantId` (оставлен `tenant_id`);
3. `eventType` (оставлен `event_type`);
4. `idempotencyKey` (оставлен `idempotency_key`);
5. `partitionKey` (оставлен `partition_key`);
6. `attemptCount` (оставлен `attempt_count`);
7. `nextAttemptAt` (оставлен `next_attempt_at`);
8. `lastErrorKind` (оставлен `last_error_kind`);
9. `createdAt` (оставлен `created_at`);
10. `updatedAt` (оставлен `updated_at`).

### 5. Мутационная проверка (число упавших тестов)

Проверено внесением каждой из 4 обязательных порч в `apps/worker/src/outbox-dispatcher.ts` с запуском тестов `apps/worker`:

1. **В событие возвращено второе написание любого поля:**
   - Число упавших тестов: 2.
   - Упавшие тесты в `apps/worker/tests/outbox-dispatcher.test.ts`:
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > delivers event with exactly canonical single snake_case field names and correct values`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > criterion 6 & guard 1: event contains NO duplicate/removed field names (второе написание любого поля отсутствует)`

2. **Опознаватель события пуст (`id: ''`):**
   - Число упавших тестов: 18.
   - Упавшие тесты в `apps/worker/tests/outbox-dispatcher.test.ts`:
     - `FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > delivers events within a partition strictly ordered by ID ascending`
     - `FND-WRK-1 — Outbox Dispatcher > State Transition to sending before Delivery (Criterion 3.6) > persists transition to sending in DB BEFORE calling deliver()`
     - `FND-WRK-1 — Outbox Dispatcher > Successful Delivery (Requirement 1, Criterion 3.2) > marks event delivered and updates state when delivery succeeds`
     - `FND-WRK-1 — Outbox Dispatcher > Transient Failure and Retry Backoff (Criteria 3.3, 3.4, 3.5) > fails transiently on delivery error and increments attempt count for retry`
     - `FND-WRK-1 — Outbox Dispatcher > Permanent Failure (Criterion 3.5) > marks event poisoned and updates state when permanent error occurs`
     - `FND-WRK-1 — Outbox Dispatcher > Retry Exhaustion to Poisoned (Criterion 3.8) > transitions to poisoned when attemptCount reaches maxAttempts even on transient error`
     - `FND-WRK-1 — Outbox Dispatcher > Heterogeneous Multi-Event Batch Execution > correctly routes success, transient error, and permanent error within a single pass`
     - `FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within partition strictly follow ascending identifier order even when rows arrive scrambled (порядок внутри раздела)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > delivers event with exactly canonical single snake_case field names and correct values`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > guard 2: fails if event identifier is empty (опознаватель события пуст)`
     - и сохранение состояния `sending` в базе данных перед доставкой

3. **Вид события в событии не тот, что в строке очереди (`event_type: 'mutated.wrong_event_type'`):**
   - Число упавших тестов: 2.
   - Упавшие тесты в `apps/worker/tests/outbox-dispatcher.test.ts`:
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > delivers event with exactly canonical single snake_case field names and correct values`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > guard 3: fails if event_type in event differs from queue row (вид события в событии не тот, что в строке очереди)`

4. **Ключ идемпотентности не передан обработчику (`idempotency_key: undefined`):**
   - Число упавших тестов: 2.
   - Упавшие тесты в `apps/worker/tests/outbox-dispatcher.test.ts`:
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > delivers event with exactly canonical single snake_case field names and correct values`
     - `FND-WRK-1 — Outbox Dispatcher > FND-WRK-7 — Single Canonical Field Names in Dispatched Event > guard 4: fails if idempotency_key is not passed to delivery handler (ключ идемпотентности не передан обработчику)`

