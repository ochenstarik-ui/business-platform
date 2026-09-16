# FND-API-47 — подключение второго фактора: начать и подтвердить

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/mfa-enrollment`.
> Кодер — только `apps/api/src/**`, тестировщик — только `apps/api/tests/**`.

## Зачем

Всё для второго фактора уже есть по отдельности: выдача секрета и проверка кода в ядре
(FND-CORE-28), хранилище секрета с изоляцией арендаторов (FND-API-46), расчёт
«обязателен ли второй фактор» (FND-CORE-29). Не хватает того, чем человек это включает.

Владелец решил 2026-09-15: **каждый включает себе сам**. Значит нужны два действия
вошедшего пользователя: получить секрет и подтвердить, что приложение его приняло.

Подтверждение обязательно: если записать секрет как рабочий сразу, человек, который
ошибся при переносе в приложение, останется без входа и без кода.

Проверено поиском: маршрутов `/mfa`, `enrollMfa`, `/sessions/mfa` в `apps/api/src` нет;
`MfaSecretStore` создаётся в `startApi` и передаётся в опции сервера, но никем не вызывается.

## Что сделать — `apps/api/src/server.ts` и новый файл службы

### 1. Служба — `apps/api/src/mfa-enrollment.ts`

```
export class MfaEnrollmentService {
  constructor(store: MfaSecretStore, deps?: { randomBytes?: RandomBytes; now?: () => Date });
  start(tenantId: string, userId: string): Promise<{ readonly secret: string }>;
  confirm(tenantId: string, userId: string, code: unknown): Promise<Result<void, ValidationError>>;
}
```

- `start`: секрет — `generateTotpSecret` из `@krona/core` с `crypto.randomBytes` по умолчанию;
  затем `store.startEnrollment`. Возвращается **только секрет**; ссылку `otpauth://` собирает
  кабинет сам через `buildTotpUri` — серверу для этого пришлось бы читать почту пользователя.
- `confirm`:
  1. `store.get`; записи нет — `{ field: 'mfa', reason: 'not_started' }`;
  2. `confirmedAt` не `null` — `{ field: 'mfa', reason: 'already_confirmed' }`;
  3. `verifyTotp({ code, secret, now, lastUsedStep })` из ядра; любой её отказ наружу
     отдаётся **одинаково**: `{ field: 'code', reason: 'invalid' }` — различать «неверный»,
     «не тот формат» и «уже использован» нельзя, иначе подбор станет осмысленным;
  4. успех — `store.confirmEnrollment(tenantId, userId, step)` с шагом из ядра.

### 2. Маршруты — `apps/api/src/server.ts`

- `POST /mfa/enrollment` — успех `200 { "secret": "…" }`.
- `POST /mfa/enrollment/confirm`, тело `{ "code": "123456" }` — успех `200 { "status": "confirmed" }`.
- Доступ — как у существующих защищённых маршрутов (та же проверка сессии и контекста
  арендатора, что у `/contacts`): без действующей сессии — `401 { "status": "invalid_session" }`.
  Арендатор и пользователь берутся **из контекста запроса**, а не из тела: иначе можно
  подключить второй фактор чужому.
- Служба приходит новой необязательной опцией `mfaEnrollmentService`; её нет — `503
  { "status": "authentication_unavailable" }`.
- Отказы службы: `not_started` и `already_confirmed` — `409 { "status": <reason> }`;
  `invalid` — `401 { "status": "invalid_code" }`. Проверка `Content-Type`, 413 и 415 — как у
  соседних маршрутов.
- **Секрет не попадает никуда, кроме тела успешного ответа `/mfa/enrollment`**: ни в журнал,
  ни в тело ошибки.
- `startApi` создаёт службу поверх уже существующего `mfaSecretStore` и передаёт в опции.

## Чего не делать

- Шаг второго фактора при входе, сброс администратором, коды восстановления в маршрутах —
  не делать: это следующие задачи.
- Ограничение частоты попыток подтверждения — отдельная задача; в отчёте отметить, что его нет.
- `mfa-secret-store.ts`, `totp.ts`, миграции не трогать.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Хранилище и сессию подменять
поддельными, как в соседних проверках `apps/api/tests`. Закрепить:

- `start`: секрет ровно 32 знака алфавита Base32 заглавными, и в `store.startEnrollment`
  уходит **тот же** секрет, что вернулся;
- `confirm` с неверным кодом: `store.confirmEnrollment` **не вызывается**, ответ `invalid`;
- **главное**: код, уже принятый ранее (тот же шаг), даёт тот же `invalid`, а не отдельную
  причину — по ответу нельзя отличить «повтор» от «неверный»;
- запись без секрета — `not_started`; уже подтверждённая — `already_confirmed`;
- успех: `confirmEnrollment` вызван с шагом, который вернуло ядро;
- маршрут: без сессии — 401 и служба не вызывалась; без опции службы — 503;
  тело не JSON — 415;
- арендатор и пользователь берутся из контекста: если в теле передать чужие идентификаторы,
  они игнорируются;
- секрет не встречается ни в одном теле ошибки.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/mfa-enrollment`
- **Что сделано:**
  1. Служба подключения второго фактора `MfaEnrollmentService` в [mfa-enrollment.ts](../../../apps/api/src/mfa-enrollment.ts):
     - Реализован класс `MfaEnrollmentService` с сигнатурами по спецификации:
       `constructor(store: MfaSecretStore, deps?: { readonly randomBytes?: RandomBytes; readonly now?: () => Date })`.
       По умолчанию генерация случайных байтов использует `crypto.randomBytes`, а время — `() => new Date()`.
     - Метод `start(tenantId, userId)`: генерирует секрет через `generateTotpSecret(this.randomBytes)` из `@krona/core`, передаёт его в хранилище `store.startEnrollment(tenantId, userId, secret)` и возвращает объект `{ secret }`. Ссылку `otpauth://` служба не собирает (её собирает клиент через `buildTotpUri`), секрет в логи не выводится.
     - Метод `confirm(tenantId, userId, code)`:
       1. Получает запись из хранилища `store.get(tenantId, userId)`. Если записи нет или секрет пустой/отсутствует — возвращает `err(new ValidationError({ field: 'mfa', reason: 'not_started' }))`.
       2. Если `confirmedAt` не `null` и не `undefined` — возвращает `err(new ValidationError({ field: 'mfa', reason: 'already_confirmed' }))`.
       3. Вызывает `verifyTotp({ code, secret: record.secret, now: this.now(), lastUsedStep: record.lastUsedStep ?? null })` из `@krona/core`. Любой отказ проверки (`invalid_type`, `invalid_format`, `replayed`, `invalid`) наружу транслируется строго одинаково: `err(new ValidationError({ field: 'code', reason: 'invalid' }))` без раскрытия причины, формата или факта повторного использования.
       4. При успехе проверки — вызывает `store.confirmEnrollment(tenantId, userId, verifyResult.value.step)` с шагом, возвращённым ядром, и возвращает `ok(undefined)`.
  2. Маршруты в [server.ts](../../../apps/api/src/server.ts):
     - `POST /mfa/enrollment`:
       - Доступен только аутентифицированным пользователям с валидной сессией (при отсутствии сессии возвращается `401 { "status": "invalid_session" }`).
       - `tenantId` и `userId` извлекаются исключительно из защищённого контекста запроса (`authenticated.context.tenantId`, `authenticated.context.userId`), любые чужие идентификаторы в теле запроса игнорируются.
       - Проверяет наличие службы `options.mfaEnrollmentService`; если опция не задана — возвращает `503 { "status": "authentication_unavailable" }`.
       - Проверяет `Content-Type` и лимит размера тела (413 и 415), если тело передано.
       - Возвращает `200 { "secret": result.secret }`. Секрет присутствует только в теле успешного ответа и нигде больше (ни в логах, ни в телах ошибок).
     - `POST /mfa/enrollment/confirm`:
       - Доступен только аутентифицированным пользователям с валидной сессией (`401 { "status": "invalid_session" }` без сессии).
       - Требует `Content-Type: application/json` (иначе 415), соблюдает лимит размера (413).
       - Извлекает поле `code` из тела запроса, вызывает `confirm(tenantId, userId, code)` с идентификаторами из контекста запроса.
       - При отказе со статусом `not_started` или `already_confirmed` возвращает `409 { "status": <reason> }`.
       - При отказе `invalid` возвращает `401 { "status": "invalid_code" }`.
       - При успехе возвращает `200 { "status": "confirmed" }`.
     - Маршруты защищены от перехвата модульным хостом (`!pathname.startsWith('/mfa/')`).
  3. Конфигурация и запуск:
     - В `ApiServerOptions` добавлена опция `mfaEnrollmentService?: Pick<MfaEnrollmentService, 'start' | 'confirm'>;`.
     - В `startApi` инстанцируется `new MfaEnrollmentService(mfaSecretStore)` и передаётся в опции сервера.
     - В [index.ts](../../../apps/api/src/index.ts) экспортирован `MfaEnrollmentService`.
  4. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал исключительно в `apps/api/src/**`. Файлы тестов `apps/api/tests/**` не исследовались и не изменялись.
     - Первый коммит содержал только поверхность (сигнатуры с `throw new Error('не реализовано')`) для старта тестера.
     - Полная реализация выполнена после сигнала тестера и покрывает все требования.
- **Статус гейта:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок)
  - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
  - `npm test` (`vitest run`) — **ПРОЙДЕН** (178 файлов тестов, 6749 тестов пройдено, 0 падений, включая все 33 теста в `apps/api/tests/mfa-enrollment.test.ts`)
  - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов собраны успешно)
- **Спорные моменты и примечания:**
  - Ограничение частоты попыток подтверждения (rate limiting) в рамках данной задачи не делалось согласно секции «Чего не делать», это отдельная последующая задача.
  - Шаг второго фактора при входе, сброс администратором и коды восстановления не реализовывались (следующие задачи).
