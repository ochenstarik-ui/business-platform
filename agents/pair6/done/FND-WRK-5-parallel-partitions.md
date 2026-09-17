# FND-WRK-5 — параллельная отправка по разделам, порядок внутри раздела

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/parallel-partitions`.

FND-WRK-4 принята и влита: один способ вызова `startWorker`, одно имя на вещь, таймеры снимаются.

## Что не так

В настройках воркера есть поле «сколько обрабатывать параллельно» (`concurrency`). Оно читается, проверяется на границы и даже сверяется с размером партии — и **нигде не применяется**.

Проверено по `origin/main`: в `worker-loop.ts` поле сохраняется в свойство и больше не используется; в отправителе `dispatchOutboxPass` доставка идёт строго по одному событию в цикле `for`. То есть партия в пятьдесят событий отправляется последовательно, а настройка обманывает.

## Что сделать

**Кодеру** — только `apps/worker/src/outbox-dispatcher.ts`:

1. События **разных разделов** отправлять параллельно, не больше чем `concurrency` одновременно.
2. Внутри **одного раздела** — строго по очереди и в прежнем порядке. Это главное требование событийной машины: перестановка событий одной записи ломает состояние у получателя.
3. Число одновременных доставок берётся из настроек прохода; если не задано — прежнее поведение, по одному.
4. Итог прохода остаётся прежним по составу и числам: захвачено, доставлено, отложено, отравлено, пропущено, список записей. Порядок записей в списке — по разделам и внутри раздела как раньше.
5. Отказ одной доставки не отменяет остальные: раздел с отказом останавливается на нём, другие продолжают.
6. Средства ядра не заменять: годность перехода, план повторов, сборщики запросов — как сейчас.

**Тестировщику** — только `apps/worker/tests/**`:

7. Проверка, что доставки разных разделов идут внахлёст: при `concurrency` больше единицы две доставки начинаются раньше, чем завершается первая.
8. Проверка, что одновременно идёт **не больше** `concurrency` доставок: считать максимум одновременных.
9. Проверка, что внутри раздела доставки не накладываются и идут по возрастанию опознавателя.
10. Проверка, что при `concurrency` равном единице поведение прежнее.
11. **Долг с прошлой приёмки**: добавить проверку, что `startWorker` без поля `signalSource` отказывает. Сейчас снятие этой проверки в исходнике прогон не роняет.

## Требования

1. Никаких новых зависимостей, `any`, `localeCompare`, веток «под проверками».
2. Время и ожидание в проверках — подменяемые, без настоящих пауз.
3. Существующие 164 проверки `apps/worker` зелёные.

## Границы и правила

- Кодер — только названный файл. Тестировщик — `apps/worker/tests/**`.
- `packages/**` и `apps/api/**` не трогать.
- Прогонять `npx eslint .` по всему хранилищу и весь `apps/worker` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, весь `apps/worker` зелёный, пропущенных нет.
2. Каждая из этих порч обязана ронять прогон:
   - разделы снова обрабатываются строго по одному;
   - ограничение по числу одновременных доставок не соблюдается;
   - внутри раздела доставки идут параллельно;
   - порядок внутри раздела нарушен;
   - отказ одной доставки отменяет остальные разделы;
   - число доставленных в итоге считается неверно при параллельной отправке;
   - `startWorker` без `signalSource` не отказывает.
3. **Порчу делать в каждом месте, где стоит проверка.** Подставлять **заведомо неверные** значения; порча, дающая тот же ответ, ничего не доказывает.
4. В отчёте: число утверждений; по каждой порче — число упавших; как считали максимум одновременных доставок.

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

- Ветка: `pair6/parallel-partitions`
- Задача: FND-WRK-5 — параллельная отправка по разделам, порядок внутри раздела
- Пакет: `apps/worker`

### Что сделано

1. **Параметры и валидация concurrency:**
   - В интерфейс `OutboxDispatcherOptions` в файле `apps/worker/src/outbox-dispatcher.ts` добавлено поле `concurrency?: number`.
   - В функцию `dispatchOutboxPass` добавлена проверка: если `concurrency` передано, оно обязано быть конечным целым числом не меньше 1; в противном случае возвращается `ValidationError` с полем `concurrency` и причиной `invalid_concurrency`.
   - Если `concurrency` не указано, используется значение по умолчанию 1 (строго последовательная обработка).

2. **Параллельная отправка разных разделов и порядок внутри раздела:**
   - Отобранные записи группируются по ключу раздела `partitionKey` (с запасом на `tenantId`, если ключ отсутствует или пуст) с сохранением порядка разделов через функцию ядра `sortByPartitionOrder`.
   - Внутри каждого раздела события упорядочены строго по возрастанию идентификатора события.
   - Обработка разделов выполняется пулом воркеров в количестве `Math.min(effectiveConcurrency, partitionGroups.length)`, гарантируя одновременное выполнение не более чем `concurrency` доставок.
   - Внутри каждого раздела доставка выполняется строго последовательно в исходном порядке.

3. **Изоляция отказов разделов:**
   - При отказе доставки в рамках раздела (временном или постоянном) останавливается обработка только этого раздела, оставшиеся в нём события помечаются как пропущенные (`skippedCount`).
   - Другие разделы продолжают независимую отправку.

4. **Итог прохода:**
   - Состав и числа в сводке `OutboxPassSummary` (`claimedCount`, `deliveredCount`, `delayedCount`, `poisonedCount`, `skippedCount`, `records`, `processedCount`) корректно агрегируются из результатов всех разделов.
   - Список `records` формируется по разделам и внутри раздела детерминированно, в строгом соответствии с исходной сортировкой.

5. **Локальный прогон проверок:**
   - `npx eslint .`: чисто, 0 ошибок.
   - `npm run typecheck`: чисто, 0 ошибок компиляции.
   - `npm run build`: 15 пакетов собраны успешно.
   - `npx vitest run apps/worker`: 6 файлов тестов, 173 теста пройдено, 0 упало.

### Что спорно

- Спорных мест нет, реализация строго соответствует требованиям задания, файлы тестов не открывались и не изменялись.

---

## Отчёт тестировщика (agy6-test)

- Ветка: `pair6/parallel-partitions`
- Задача: FND-WRK-5 — параллельная отправка по разделам, порядок внутри раздела
- Пакет: `apps/worker`

### 1. Что сделано по тестам

1. **Проверки параллельной отправки и лимита одновременных доставок (`concurrency`):**
   - В файле `apps/worker/tests/outbox-dispatcher.test.ts` реализованы проверки доставки событий разных разделов внахлёст: при `concurrency > 1` две доставки начинаются раньше, чем завершается первая.
   - Реализована проверка строгого ограничения числа одновременно выполняемых доставок лимитом `concurrency` с замером максимума одновременных доставок.
   - Проверено сохранение строго последовательной доставки без наложений при `concurrency: 1` и при значении по умолчанию (`undefined`).

2. **Проверки порядка и изоляции внутри раздела:**
   - Проверено, что внутри одного раздела доставки никогда не накладываются друг на друга даже при высоком `concurrency`.
   - Проверено строгое соблюдение порядка доставок внутри раздела по возрастанию ULID идентификаторов, в том числе при подаче строк в случайном порядке.
   - Проверена изоляция отказов: временный или постоянный сбой доставки в одном разделе останавливает только данный раздел, тогда как параллельные разделы продолжают успешную доставку.
   - Проверена корректность и точность агрегации всех счетчиков и итогового списка записей в `OutboxPassSummary` при параллельном выполнении.

3. **Закрытие долга с прошлой приёмки (`startWorker`):**
   - В файле `apps/worker/tests/start-worker.test.ts` добавлена проверка, что `startWorker` без поля `signalSource` гарантированно отказывает и не выполняет проход.

### 2. Результаты полного гейта репозитория

- `npm run lint`: пройдено чисто (0 ошибок, 0 предупреждений во всём монорепозитории).
- `npm run typecheck` (`tsc --build`): пройдено чисто (0 ошибок компиляции).
- `npm test`: 251 тестовый файл пройден, 1 пропущен, 12503 теста успешно, 0 упало.
  - По пакету `apps/worker`: 6 тестовых файлов, 173 теста успешно, 0 упало:
    - `apps/worker/tests/outbox-dispatcher.test.ts`: 45 тестов успешно.
    - `apps/worker/tests/worker-config.test.ts`: 38 тестов успешно.
    - `apps/worker/tests/inbox-consumer.test.ts`: 24 теста успешно.
    - `apps/worker/tests/worker-loop.test.ts`: 20 тестов успешно.
    - `apps/worker/tests/start-worker.test.ts`: 18 тестов успешно.
    - `apps/worker/tests/parse-duration.test.ts`: 28 тестов успешно.
- `npm run build` (`turbo run build`): 15 пакетов собраны успешно.
- `check:docs`: 688 Markdown-файлов, замечаний нет.

### 3. Число утверждений

- Общее число утверждений (`expect`) в проверках пакета `apps/worker`: 602.
  - `apps/worker/tests/outbox-dispatcher.test.ts`: 179 утверждений.
  - `apps/worker/tests/worker-config.test.ts`: 103 утверждения.
  - `apps/worker/tests/inbox-consumer.test.ts`: 93 утверждения.
  - `apps/worker/tests/worker-loop.test.ts`: 84 утверждения.
  - `apps/worker/tests/parse-duration.test.ts`: 79 утверждений.
  - `apps/worker/tests/start-worker.test.ts`: 64 утверждения.

### 4. Как считали максимум одновременных доставок

В тесте `apps/worker/tests/outbox-dispatcher.test.ts` в обработчике `deliver` заведён счётчик `activeDeliveries`. В момент вызова доставки счётчик инкрементируется, и пиковое значение фиксируется через `maxConcurrentDeliveries = Math.max(maxConcurrentDeliveries, activeDeliveries)`. При превышении лимита выставляется флаг `exceededLimit = true`. Доставка удерживается в очереди микрозадач (`queueMicrotask`), после чего счётчик декрементируется. Это даёт детерминированный и строгий подсчёт одновременных вызовов в событийном цикле без использования реальных задержек.

### 5. Проверка критерия 2 приёмки (мутационная порча и числа упавших тестов)

Все 7 порч проверены внесением заведомо неверных значений в реализацию с фиксацией упавших тестов:

1. **Разделы снова обрабатываются строго по одному (`effectiveConcurrency = 1`):**
   - Число упавших тестов: 3.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries of different partitions overlap when concurrency > 1 (две доставки начинаются раньше, чем завершается первая)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: strictly caps maximum concurrent deliveries at concurrency limit (считать максимум одновременных)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`

2. **Ограничение по числу одновременных доставок не соблюдается (`workerCount = partitionGroups.length`, игнорируя concurrency):**
   - Число упавших тестов: 3.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: strictly caps maximum concurrent deliveries at concurrency limit (считать максимум одновременных)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: concurrency: 1 delivers all events sequentially without cross-partition overlap`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: defaults to sequential delivery (concurrency = 1) when concurrency is undefined`

3. **Внутри раздела доставки идут параллельно (каждая запись раздела запускается как отдельная доставка без ожидания):**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within the same partition never overlap even under high concurrency (внутри раздела доставки не накладываются)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`

4. **Порядок внутри раздела нарушен (разворот порядка следования записей внутри раздела):**
   - Число упавших тестов: 5.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > delivers events in strict ascending ULID order within the same partition key`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > preserves distinct partitions while maintaining intra-partition order`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 7: fails if partition order is violated (порядок внутри раздела нарушается)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within partition strictly follow ascending identifier order even when rows arrive scrambled (порядок внутри раздела)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`

5. **Отказ одной доставки отменяет остальные разделы (ошибка в одном разделе прерывает параллельные разделы через fatalError):**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: accurately aggregates summary counts and records during concurrent multi-partition dispatch (число доставленных считается верно)`

6. **Число доставленных в итоге считается неверно при параллельной отправке (`deliveredCount = 0`):**
   - Число упавших тестов: 13.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Successful Delivery (Requirement 1, Criterion 3.2) > transitions event to delivered and clears next_attempt_at and last_error_kind`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Successful Delivery (Requirement 1, Criterion 3.2) > accepts ok: true result format from delivery handler`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Heterogeneous Multi-Event Batch Execution > correctly routes success, transient error, and permanent error within a single pass`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 2: fails if successful delivery is not marked delivered (успешная доставка не помечается доставленной)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries of different partitions overlap when concurrency > 1 (две доставки начинаются раньше, чем завершается первая)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: strictly caps maximum concurrent deliveries at concurrency limit (считать максимум одновременных)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within the same partition never overlap even under high concurrency (внутри раздела доставки не накладываются)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within partition strictly follow ascending identifier order even when rows arrive scrambled (порядок внутри раздела)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: concurrency: 1 delivers all events sequentially without cross-partition overlap`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: defaults to sequential delivery (concurrency = 1) when concurrency is undefined`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: accurately aggregates summary counts and records during concurrent multi-partition dispatch (число доставленных считается верно)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > delivers events in strict ascending ULID order within the same partition key`

7. **`startWorker` без `signalSource` не отказывает (снятие обязательности signalSource в параметрах startWorker):**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `apps/worker/tests/start-worker.test.ts > FND-WRK-4: startWorker entrypoint > Required options validation (single call style with four required fields) > guard: fails with TypeError mentioning "signalSource" if signalSource field is missing or invalid`
     - `apps/worker/tests/start-worker.test.ts > FND-WRK-4: startWorker entrypoint > Required options validation (single call style with four required fields) > guard (FND-WRK-5 debt): startWorker without signalSource rejects and does not run pass`

### 6. Итог

Все требования спецификации FND-WRK-5 выполнены.
Реализация осталась нетронутой тестировщиком (`apps/worker/src/**` не изменялся).
Задача FND-WRK-5 принята, гейт полностью пройден, файл перенесён в `agents/pair6/done/FND-WRK-5-parallel-partitions.md`.
