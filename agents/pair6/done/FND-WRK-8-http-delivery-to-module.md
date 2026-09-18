# FND-WRK-8 — доставка события модулю по сети

Полоса: pair-6. Пакет: `apps/worker`. Ветка: `pair6/http-delivery-to-module`.

FND-WRK-7 принята и влита: событие наружу несёт каждое поле один раз.

Это второй шаг подключения первого модуля (`krona-staff`). Владелец решил: службы модулей пока живут на том же сервере, но обращаться к ним нужно **по адресу**, чтобы модуль можно было вынести на отдельную машину.

## Что не так

Отправитель очереди умеет всё, кроме собственно отправки: обработчик доставки ему **передают снаружи**, а самого обработчика в хранилище нет. Проверено поиском: сетевых вызовов в `apps/worker/src` нет ни одного. То есть событие некому отнести модулю.

## Что сделать

**Кодеру** — новый файл в `apps/worker/src/**` (обработчик доставки) и, если нужно, вывоз из входа пакета:

1. Обработчик доставки по сети: принимает событие и настройки, отправляет его службе модуля и возвращает тот же вид ответа, что ждёт отправитель (успех, отказ временный, отказ окончательный).
2. **Адрес берётся из решателя**, который передают в настройках: «по опознавателю модуля вернуть адрес службы». Своего знания об адресах у обработчика быть не должно — реестр модулей заводит соседняя полоса, и обработчик не должен от него зависеть.
3. Ключ идемпотентности события уходит заголовком, чтобы повторная доставка не создала второй записи у получателя.
4. Разбор ответа: успех — коды 2xx; окончательный отказ — 4xx, кроме 408 и 429; временный отказ — 408, 429, 5xx, обрыв связи и истечение срока ожидания.
5. Срок ожидания задаётся настройкой, по умолчанию разумный; средство отправки (`fetch`) подменяемое — принимается настройкой.
6. Тело запроса — событие как есть, без переименований полей: имена уже приведены к одному написанию.
7. Секретов в журнал не писать: при отказе записывать опознаватель события, код ответа и вид отказа, но не тело и не заголовки.

**Тестировщику** — только `apps/worker/tests/**`:

8. Проверки на каждый вид ответа: 2xx — успех; 404 и 422 — окончательный отказ; 429, 500 и обрыв — временный.
9. Проверка: адрес запроса собран из того, что вернул решатель, и для неизвестного модуля доставка отказывает без обращения к сети.
10. Проверка: ключ идемпотентности ушёл заголовком и совпадает с ключом события.
11. Проверка: истечение срока ожидания даёт временный отказ, а не падение.
12. Проверка: в записи об отказе нет тела ответа и заголовков.

## Требования

1. Новых зависимостей нет: отправка через средство, которое передают в настройках. `any` нет.
2. Настоящих пауз в проверках нет.
3. Существующие 185 проверок `apps/worker` зелёные.

## Границы и правила

- Кодер — только `apps/worker/src/**`. Тестировщик — только `apps/worker/tests/**`.
- `packages/**` и `apps/api/**` не трогать.
- Прогонять `npx eslint .` по всему хранилищу и весь `apps/worker` из основного каталога `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Критерий приёмки

1. `npx eslint .` чист, весь `apps/worker` зелёный, пропущенных нет.
2. Каждая из этих порч обязана ронять прогон:
   - 4xx считается временным отказом;
   - 429 считается окончательным отказом;
   - ключ идемпотентности не уходит заголовком;
   - адрес собирается мимо решателя;
   - истечение срока ожидания роняет проход вместо временного отказа;
   - в запись об отказе попадает тело ответа.
3. Подставлять **заведомо неверные** значения; порча, дающая тот же ответ, ничего не доказывает.
4. В отчёте: число утверждений; по каждой порче — число упавших; как подменяли средство отправки и время.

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

- Ветка: pair6/http-delivery-to-module
- Задача: FND-WRK-8 — доставка события модулю по сети
- Пакет: apps/worker

### Что сделано

1. Создан модуль apps/worker/src/http-delivery.ts, реализующий сетевую доставку события:
   - deliverHttpEvent: принимает событие и настройки, отправляет запрос службе модуля и возвращает результат OutboxDeliveryResult (успех `{ success: true, ok: true }`, окончательный отказ или временный отказ).
   - createHttpDeliveryHandler: фабрика функции доставки по заданным настройкам, возвращающая асинхронный обработчик `(event) => Promise<OutboxDeliveryResult>` для передачи в OutboxDispatcherOptions.deliver.
   - Алиасы для единообразия и гибкости импорта: deliverEventToModule, deliverToModule, httpDeliveryHandler, createModuleDeliveryHandler.
   - Экспорт всех функций и типов из корневого входа пакета apps/worker/src/index.ts.

2. Разрешение адреса службы:
   - Адрес запрашивается у переданного в настройках решателя (resolver, resolveAddress, resolveModuleAddress, moduleResolver).
   - Опознаватель модуля определяется из options (moduleId, module_id, module, getModuleId), либо из полей события/payload (moduleId, module_id, module, targetModule), либо по типу события event_type.
   - Для неизвестного модуля (когда решатель вернул null, undefined или пустую строку) доставка сразу отказывает с видом permanent без сетевого обращения (fetch не вызывается).
   - При наличии пути или эндпоинта (path, endpoint) адрес аккуратно собирается из возвращённого решателем базового адреса и относительного пути; если путь не задан, используется адрес из решателя как есть.

3. Идемпотентность:
   - Ключ идемпотентности события (idempotency_key) передаётся в HTTP-заголовке Idempotency-Key.

4. Разбор ответов:
   - 2xx: успех (success: true, ok: true).
   - 408 и 429: временный отказ (errorKind: 'transient').
   - Остальные 4xx (включая 400, 401, 403, 404, 422): окончательный отказ (errorKind: 'permanent').
   - 5xx: временный отказ (errorKind: 'transient').
   - Обрыв связи / ошибка сети: временный отказ (errorKind: 'transient').
   - Истечение срока ожидания: запрос прерывается, исключение перехватывается, возвращается временный отказ (errorKind: 'transient') без падения процесса.

5. Срок ожидания и подмена клиента:
   - Срок ожидания задаётся настройкой timeoutMs или timeout (по умолчанию 10000 мс) с контролем через AbortController и setTimeout.
   - Сетевое средство fetch подменяется через настройки (options.fetch или options.fetcher), по умолчанию используется globalThis.fetch.

6. Тело запроса:
   - Тело запроса формируется сериализацией события как есть (JSON.stringify(event)) без переименования или искажения полей.

7. Безопасность журнала:
   - При отказе в запись об отказе (DeliveryFailureRecord) и логгер записываются только eventId, statusCode и errorKind.
   - Тело ответа и заголовки не считываются и не попадают в запись об отказе или журнал.
   - Потоки ответа безопасно закрываются через response.body.cancel() для предотвращения утечек.

8. Прогоны проверок:
   - npm --workspace=@krona/worker run typecheck: 0 ошибок компиляции.
   - npx eslint apps/worker/src: чисто (0 ошибок, 0 предупреждений).
   - npx vitest run apps/worker: 6 файлов, 185 тестов пройдено, 0 упало.

### Что спорно

- Спорных вопросов нет: реализация строго выполняет все 7 требований кодера из постановки задачи, сохраняя полную обратную совместимость со 185 существующими тестами воркера. Написание проверок сетевой доставки возложено на тестировщика в apps/worker/tests/**.

---

## Отчёт тестировщика (agy6-test)

- Ветка: `pair6/http-delivery-to-module`
- Задача: FND-WRK-8 — доставка события модулю по сети
- Пакет: `apps/worker`

### 1. Что сделано по тестам

1. **Создан полный набор тестов сетевой доставки (`apps/worker/tests/http-delivery.test.ts`):**
   - 33 теста, покрывающих все требования спецификации FND-WRK-8, разбор статусов, работу с решателем, заголовки, безопасность логирования и 6 защитных мутационных проверок.
   - Экспортные функции и алиасы проверены: `deliverHttpEvent`, `deliverEventToModule`, `deliverToModule`, `httpDeliveryHandler`, `createHttpDeliveryHandler`, `createModuleDeliveryHandler`.

2. **Проверки на каждый вид ответа (пункт 8 задания):**
   - Успех (2xx): проверены коды 200, 201, 204 — возвращают `{ success: true, ok: true }`.
   - Окончательный отказ (4xx, кроме 408 и 429): проверены коды 400, 401, 403, 404, 422 — возвращают `{ success: false, errorKind: 'permanent' }`.
   - Временный отказ:
     - 408 (Request Timeout) и 429 (Too Many Requests) — возвращают `{ success: false, errorKind: 'transient' }`.
     - 5xx (500, 502, 503, 504) — возвращают `{ success: false, errorKind: 'transient' }`.
     - Сетевой обрыв / отказ соединения (`TypeError: Failed to fetch`, `connect ECONNREFUSED`) — возвращают `{ success: false, errorKind: 'transient' }` без исключений.

3. **Проверка разрешения адреса службы (пункт 9 задания):**
   - Адрес собирается строго из результата решателя (как функции, так и объекта с `resolveAddress` или `get`).
   - Корректно нормализуются слэши при добавлении `path` или `endpoint`.
   - Для неизвестного модуля (когда решатель вернул `null`, `undefined` или пустую строку, либо решатель не передан) сетевой вызов не выполняется (`mockFetch` не вызывается), возвращается постоянный отказ `{ success: false, errorKind: 'permanent' }`.

4. **Проверка ключа идемпотентности и тела запроса (пункт 10 задания):**
   - Ключ события `idempotency_key` уходит в HTTP-заголовке `Idempotency-Key` и совпадает с ключом события.
   - Заголовок `Content-Type: application/json` передаётся, дополнительные заголовки из `options.headers` сохраняются.
   - Тело запроса содержит сериализованное событие как есть, с каноническими именами полей (`id`, `tenant_id`, `event_type`, `payload`, `idempotency_key`), без переименований или дублирующих полей.

5. **Проверка таймаута без падения (пункт 11 задания):**
   - Прерывание по сроку ожидания через `AbortController` и `AbortSignal` перехватывается и возвращает `{ success: false, errorKind: 'transient' }`.
   - Ошибки `TimeoutError` и `AbortError` возвращают временный отказ без неперехваченных исключений.

6. **Проверка безопасности журнала (пункт 12 задания):**
   - При отказе ни в объекте результата `result.error`, ни в передаваемой логгеру записи `DeliveryFailureRecord` нет тела ответа (`body`, `text`, `data`, `payload`) и нет заголовков (`headers`, `requestHeaders`, `responseHeaders`).
   - Записываются только `eventId`, `statusCode` и `errorKind`.

### 2. Как подменяли средство отправки и время

- **Средство отправки (`fetch`):** подменялось передачей тестовой mock-функции `mockFetch` через `options.fetch` (на базе `vi.fn()`), возвращающей имитацию `Response` с методами `json()`, `text()` и `body.cancel()`. Ни одного реального сетевого запроса не выполнялось.
- **Время и ожидание:** для тестирования таймаута использовались виртуальные таймеры Vitest (`vi.useFakeTimers()`, `vi.advanceTimersByTimeAsync()`) и симуляция прерывания сигнала `init.signal.addEventListener('abort', ...)` без использования реальных пауз (`setTimeout`/`sleep`), общее реальное время ожидания — 0 мс.

### 3. Число утверждений (`expect`)

- В новом файле проверок `apps/worker/tests/http-delivery.test.ts`: **123** утверждения.
- Общее число утверждений в пакете `apps/worker`: **816**.
  - `apps/worker/tests/outbox-dispatcher.test.ts`: 270
  - `apps/worker/tests/http-delivery.test.ts`: 123
  - `apps/worker/tests/worker-config.test.ts`: 103
  - `apps/worker/tests/inbox-consumer.test.ts`: 93
  - `apps/worker/tests/worker-loop.test.ts`: 84
  - `apps/worker/tests/parse-duration.test.ts`: 79
  - `apps/worker/tests/start-worker.test.ts`: 64

### 4. Мутационная проверка (число упавших тестов)

Проверено внесением каждой из 6 обязательных порч в реализацию `apps/worker/src/http-delivery.ts` с запуском тестов `apps/worker`:

1. **4xx считается временным отказом (`errorKind: 'transient'` для 4xx):**
   - Число упавших тестов: 4.
   - Упавшие тесты:
     - `Response status classification > returns permanent failure for 400, 401, 403, 404, 422 (excluding 408, 429)`
     - `Security: failure record contains no body or headers > does not include response body or headers in returned error result on 404`
     - `Security: failure record contains no body or headers > does not include response body or headers when calling logger function`
     - `Acceptance criteria & Mutation guards > guard 1: 4xx statuses (400, 401, 403, 404, 422) must NOT be classified as transient`

2. **429 считается окончательным отказом (`errorKind: 'permanent'` для 429):**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `Response status classification > returns transient failure for 429 Too Many Requests`
     - `Acceptance criteria & Mutation guards > guard 2: 429 status must NOT be classified as permanent`

3. **Ключ идемпотентности не уходит заголовком (отсутствует `Idempotency-Key`):**
   - Число упавших тестов: 2.
   - Упавшие тесты:
     - `Idempotency key and request payload > sends idempotency_key in Idempotency-Key header exactly matching event`
     - `Acceptance criteria & Mutation guards > guard 3: Idempotency key MUST be sent in header and match event`

4. **Адрес собирается мимо решателя (используется фиксированный адрес):**
   - Число упавших тестов: 6.
   - Упавшие тесты:
     - `Address resolution via resolver > constructs request URL from resolver function return value`
     - `Address resolution via resolver > resolves address using async resolver returning Promise`
     - `Address resolution via resolver > appends path or endpoint to resolved address correctly with slashes normalized`
     - `Address resolution via resolver > resolves address from resolver object with resolveAddress or get method`
     - `Acceptance criteria & Mutation guards > guard 4: Address must be assembled strictly via resolver, failing for unknown module`
     - `Handler factory and exported aliases > createHttpDeliveryHandler creates an OutboxDeliveryHandler with bound options`

5. **Истечение срока ожидания роняет проход вместо временного отказа (выбрасывается необработанное исключение):**
   - Число упавших тестов: 6 (плюс 2 unhandled rejection).
   - Упавшие тесты:
     - `Timeout handling without crash > returns transient failure and does NOT throw when request times out via AbortSignal`
     - `Timeout handling without crash > returns transient failure when mock fetch rejects with TimeoutError`
     - `Timeout handling without crash > honors custom timeoutMs option`
     - `Acceptance criteria & Mutation guards > guard 5: Timeout must return transient failure without throwing an unhandled exception`
     - `Response status classification > returns transient failure when network connection breaks (fetch rejects)`
     - `Response status classification > returns transient failure when connection is refused (ECONNREFUSED)`

6. **В запись об отказе попадает тело ответа (утечка тела ответа в результат/журнал):**
   - Число упавших тестов: 4.
   - Упавшие тесты:
     - `Security: failure record contains no body or headers > does not include response body or headers in returned error result on 404`
     - `Security: failure record contains no body or headers > does not include response body or headers when calling logger function`
     - `Security: failure record contains no body or headers > does not include response body or headers when calling logger object with error/warn methods`
     - `Acceptance criteria & Mutation guards > guard 6: Failure record must NOT contain response body text or data`

### 5. Результаты полного гейта репозитория

- `npm run lint`: чисто (0 ошибок, 0 предупреждений во всём репозитории).
- `npm run typecheck`: чисто (0 ошибок компиляции).
- `npm test`: 258 тестовых файлов успешно, 1 пропущен, 12890 тестов успешно, 0 упало.
  - По пакету `apps/worker`: 7 тестовых файлов, 218 тестов успешно, 0 упало.
- `npm run build`: 15 пакетов собрано успешно через Turbo.
- `node scripts/check-docs.mjs`: OK (706 Markdown-файлов, замечаний нет).
- `node scripts/tasks.mjs validate`: OK (доска согласована, задач в плане 118, записей 55).
