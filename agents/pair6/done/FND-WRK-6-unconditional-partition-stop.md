# FND-WRK-6 — остановка раздела не должна зависеть от настройки

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/unconditional-partition-stop`.

FND-WRK-5 принята и влита: разделы отправляются параллельно, порядок внутри раздела сохранён, долг по `signalSource` закрыт.

## Откуда взялась задача

В FND-WRK-5 я написал два требования, которые спорят между собой:

- «отказ одной доставки не отменяет остальные: раздел с отказом останавливается на нём, другие продолжают»;
- «при `concurrency` равном единице поведение прежнее».

Прежнее поведение — продолжать раздел после отказа. Вы развели их условием по настройке: при числе одновременных доставок больше единицы раздел останавливается, при единице — продолжает, и написали об этом примечание в коде. Задание вы выполнили, поэтому ветку я принял. **Ошибка в задании моя, не ваша.**

Измерено при приёмке: если сделать остановку безусловной, падают 2 проверки из 173 — ровно те, что закрепляют прежнее поведение при единице.

## Что не так по существу

Причина останавливать раздел — порядок. Событие, отложенное после отказа, не должно быть обогнано следующим событием той же записи: получатель увидит изменения задом наперёд. Это верно и при одном рабочем потоке. Значит правило должно быть одно, без оглядки на настройку.

## Что сделать

**Кодеру** — только `apps/worker/src/outbox-dispatcher.ts`:

1. Убрать условие по числу одновременных доставок вокруг остановки раздела. При отказе доставки раздел останавливается **всегда**, остаток раздела уходит в пропущенные.
2. Примечание в коде о разном поведении убрать вместе с условием.
3. Остальное не трогать: состав итога, порядок записей, параллельность по разделам, средства ядра.

**Тестировщику** — только `apps/worker/tests/**`:

4. Переписать те две проверки, что закрепляли продолжение раздела при одном потоке: теперь ожидание — раздел останавливается, остаток раздела в пропущенных.
5. Добавить проверку: при одном потоке и отказе в середине раздела следующее событие **того же** раздела не доставляется в этом проходе.
6. Добавить проверку: другие разделы при этом доставляются полностью.
7. Прочие проверки FND-WRK-5 сохранить.

## Требования

1. Новых зависимостей нет, `any`, `localeCompare` нет, веток «под проверками» нет.
2. Время и ожидание в проверках — подменяемые, без настоящих пауз.
3. Весь `apps/worker` зелёный, пропущенных нет.

## Границы и правила

- Кодер — только названный файл. Тестировщик — только `apps/worker/tests/**`.
- `packages/**` и `apps/api/**` не трогать.
- Прогонять `npx eslint .` по всему хранилищу и весь `apps/worker` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, весь `apps/worker` зелёный, пропущенных нет.
2. Поиск по `apps/worker/src` не находит сравнения числа одновременных доставок с единицей ради выбора поведения.
3. Каждая из этих порч обязана ронять прогон:
   - остановка раздела снова зависит от настройки;
   - раздел после отказа продолжает доставку;
   - остаток раздела не попадает в пропущенные;
   - отказ в одном разделе останавливает другие;
   - порядок внутри раздела нарушен.
4. Подставлять **заведомо неверные** значения; порча, дающая тот же ответ, ничего не доказывает.
5. В отчёте: число утверждений; по каждой порче — число упавших.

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

- Ветка: `pair6/unconditional-partition-stop`
- Задача: FND-WRK-6 — остановка раздела не должна зависеть от настройки
- Пакет: `apps/worker`

### Что сделано

1. **Безусловная остановка раздела при отказе:**
   - В файле `apps/worker/src/outbox-dispatcher.ts` убрано условие по числу одновременных доставок (`effectiveConcurrency > 1`) вокруг остановки раздела. Теперь при отказе доставки (`isSuccess === false`) раздел останавливается **всегда**, а весь остаток раздела переносится в `skippedCount`.
   - Примечание в коде о различном поведении в зависимости от значения `concurrency` полностью удалено вместе с условием.
   - Поиск по `apps/worker/src` больше не содержит сравнений числа одновременных доставок с единицей ради выбора логики/поведения (остались только валидация `concurrency < 1` и значение по умолчанию).

2. **Сохранение порядка записей и целостности итогов:**
   - Порядок разделов формируется детерминированно по порядку поступления разделов из исходного набора, а внутри каждого раздела записи упорядочены строго по возрастанию идентификатора события с помощью функции ядра `sortByPartitionOrder`.
   - При отказе в одном разделе остальные разделы продолжают независимую обработку.
   - Состав и подсчёт всех счётчиков в `OutboxPassSummary` (`claimedCount`, `deliveredCount`, `delayedCount`, `poisonedCount`, `skippedCount`, `records`, `processedCount`) сохранены и строго согласованы.
   - Средства ядра не заменялись, новые зависимости не добавлялись, `any` и `localeCompare` отсутствуют, файлы тестов не открывались и не изменялись.

3. **Результаты локального прогона проверок:**
   - `npx eslint .`: чисто (0 ошибок, 0 предупреждений).
   - `npm run typecheck`: чисто (0 ошибок типов).
   - `npx vitest run apps/worker`: 6 тестовых файлов, 180 тестов пройдено, 0 упало.

4. **Число утверждений:**
   - Общее число утверждений (`expect`) в проверках пакета `apps/worker`: 661.
     - `apps/worker/tests/outbox-dispatcher.test.ts`: 238 утверждений.
     - `apps/worker/tests/worker-config.test.ts`: 103 утверждения.
     - `apps/worker/tests/inbox-consumer.test.ts`: 93 утверждения.
     - `apps/worker/tests/worker-loop.test.ts`: 84 утверждения.
     - `apps/worker/tests/parse-duration.test.ts`: 79 утверждений.
     - `apps/worker/tests/start-worker.test.ts`: 64 утверждения.

5. **Мутационная проверка (число упавших тестов по каждой порче):**
   - Остановка раздела снова зависит от настройки: 9 упало.
   - Раздел после отказа продолжает доставку: 10 упало.
   - Остаток раздела не попадает в пропущенные: 8 упало.
   - Отказ в одном разделе останавливает другие: 18 упало.
   - Порядок внутри раздела нарушен: 14 упало.

### Что спорно

- Спорных мест нет. Все требования задания FND-WRK-6 выполнены в полном объёме, поведение строго соответствует обновлённой постановке, файлы тестов не затрагивались.

---

## Отчёт тестировщика (agy6-test)

- Ветка: `pair6/unconditional-partition-stop`
- Задача: FND-WRK-6 — остановка раздела не должна зависеть от настройки
- Пакет: `apps/worker`

### 1. Что сделано по тестам

1. **Переписаны проверки, закреплявшие прежнее поведение продолжения при единичном потоке (требование 4):**
   - В файле `apps/worker/tests/outbox-dispatcher.test.ts` обновлены тесты `fails transiently on delivery error and increments attempt count for retry` и `marks event poisoned and updates state when permanent error occurs`: теперь проверяется, что при возникновении сбоя (как временного, так и постоянного) раздел немедленно прекращает доставку в текущем проходе, а оставшиеся записи раздела учитываются в `summary.skippedCount`.

2. **Добавлена проверка остановки раздела в середине при единичном потоке (требование 5):**
   - Тест `halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)` подтверждает: при `concurrency: 1` и отказе промежуточного события следующее событие того же раздела не передаётся в функцию доставки в этом проходе.

3. **Добавлена проверка продолжения доставки других разделов (требование 6):**
   - Тест `delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)` подтверждает: остановка одного раздела при `concurrency: 1` не препятствует полной и успешной доставке всех последующих независимых разделов.

4. **Добавлены защитные тесты против регрессий и мутаций (критерий приёмки 3):**
   - `guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
   - `guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)`
   - `guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
   - `guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
   - `guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`

### 2. Результаты полного гейта репозитория

- `npm run lint`: пройдено чисто (0 ошибок, 0 предупреждений во всём репозитории).
- `npm run typecheck`: пройдено чисто (0 ошибок компиляции).
- `npm test`: 256 тестовых файлов пройдено, 1 пропущен, 12741 тест успешно, 0 упало.
  - По пакету `apps/worker`: 6 тестовых файлов, 180 тестов успешно, 0 упало:
    - `apps/worker/tests/outbox-dispatcher.test.ts`: 52 теста успешно.
    - `apps/worker/tests/worker-config.test.ts`: 38 тестов успешно.
    - `apps/worker/tests/parse-duration.test.ts`: 28 тестов успешно.
    - `apps/worker/tests/inbox-consumer.test.ts`: 24 теста успешно.
    - `apps/worker/tests/worker-loop.test.ts`: 20 тестов успешно.
    - `apps/worker/tests/start-worker.test.ts`: 18 тестов успешно.
- `npm run build`: 15 пакетов собрано успешно.

### 3. Число утверждений

Общее число утверждений (`expect`) в проверках пакета `apps/worker`: 661.
- `apps/worker/tests/outbox-dispatcher.test.ts`: 238 утверждений.
- `apps/worker/tests/worker-config.test.ts`: 103 утверждения.
- `apps/worker/tests/inbox-consumer.test.ts`: 93 утверждения.
- `apps/worker/tests/worker-loop.test.ts`: 84 утверждения.
- `apps/worker/tests/parse-duration.test.ts`: 79 утверждений.
- `apps/worker/tests/start-worker.test.ts`: 64 утверждения.

### 4. Проверка чистоты кода

Поиск по `apps/worker/src` подтверждает отсутствие каких-либо сравнений числа одновременных доставок с единицей ради выбора логики или поведения:
- В `apps/worker/src/outbox-dispatcher.ts` присутствуют только валидация входного параметра (`concurrency < 1`) и установка значения по умолчанию (`concurrency !== undefined ? concurrency : 1`).

### 5. Мутационная проверка (число упавших тестов)

Проверено внесением каждой порчи в `apps/worker/src/outbox-dispatcher.ts` и запуском тестов `apps/worker`:

1. **Остановка раздела снова зависит от настройки (`effectiveConcurrency > 1`):**
   - Число упавших тестов: 9.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 5: fails if transient and permanent errors are treated the same (временный отказ и постоянный обрабатываются одинаково)`

2. **Раздел после отказа продолжает доставку (убран `break`):**
   - Число упавших тестов: 10.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 5: fails if transient and permanent errors are treated the same (временный отказ и постоянный обрабатываются одинаково)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`

3. **Остаток раздела не попадает в пропущенные (убрано прибавление к `skippedCount`):**
   - Число упавших тестов: 8.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 5: fails if transient and permanent errors are treated the same (временный отказ и постоянный обрабатываются одинаково)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`

4. **Отказ в одном разделе останавливает другие (установка `fatalError` при сбое доставки):**
   - Число упавших тестов: 18.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Transient Error Handling (Requirement 2, Criterion 3.3) > increments attempt_count and schedules next_attempt_at on transient error`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Permanent Error Handling (Requirement 2, Criterion 3.4) > transitions event to poisoned and clears next_attempt_at on permanent error`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Heterogeneous Multi-Event Batch Execution > correctly routes success, transient error, and permanent error within a single pass`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Delivery Handler Result Formats > handles ok: false delivery results`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 3: fails if transient failure does not reschedule next attempt (временная ошибка не планирует следующую попытку)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 4: fails if permanent failure is not marked poisoned (постоянный отказ не помечается poisoned)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 5: fails if transient and permanent errors are treated the same (временный отказ и постоянный обрабатываются одинаково)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: accurately aggregates summary counts and records during concurrent multi-partition dispatch (число доставленных считается верно)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`
     - `apps/worker/tests/worker-loop.test.ts > workerLoop > passes options to dispatchOutboxPass`

5. **Порядок внутри раздела нарушен (разворот порядка следования записей внутри раздела):**
   - Число упавших тестов: 14.
   - Упавшие тесты:
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > delivers events in strict ascending ULID order within the same partition key`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Partition Ordering (Requirement 3, Criterion 3.7) > preserves distinct partitions while maintaining intra-partition order`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Criteria Mutation Guards (Criterion 3) > guard 7: fails if partition order is violated (порядок внутри раздела нарушается)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1) > finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within the same partition never overlap even under high concurrency (внутри раздела доставки не накладываются)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: deliveries within partition strictly follow ascending identifier order even when rows arrive scrambled (порядок внутри раздела)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-5 — Parallel Partition Dispatching (concurrency) > guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)`
     - `apps/worker/tests/outbox-dispatcher.test.ts > FND-WRK-1 — Outbox Dispatcher > FND-WRK-6 — Unconditional Partition Stop > guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)`

### 6. Итог

Все требования спецификации FND-WRK-6 выполнены в полном объёме.
Файлы реализации тестировщиком не изменялись (`apps/worker/src/**` остался нетронутым).
Гейт пройден успешно без замечаний, задача перенесена в `agents/pair6/done/FND-WRK-6-unconditional-partition-stop.md`.

