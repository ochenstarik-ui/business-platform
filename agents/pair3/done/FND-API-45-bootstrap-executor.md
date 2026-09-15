# FND-API-45 — создать организацию с первым администратором: исполнитель плана

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/bootstrap-executor`.
> Кодер — только `apps/api/src/**` и строка `scripts` в `apps/api/package.json`,
> тестировщик — только `apps/api/tests/**`.

## Зачем

Кабинет поднят на домашнем сервере, но **войти в него некем**: нет ни одной организации
с администратором. План вставки уже есть — `buildBootstrapPlan` (FND-API-40/41) строит пять
вставок: `tenants`, `tenant_domains`, `roles`, `users`, `user_roles`. Но его **никто не вызывает**.

Нужно то, что этот план выполняет: одна команда создаёт организацию и первого
администратора, после чего можно войти по адресу организации, почте и паролю (FND-API-43/44).

Адрес организации при регистрации выдаётся **случайный** (решение владельца 2026-09-15) —
`generateTenantDomain` (FND-CORE-25).

Проверено поиском: `buildBootstrapPlan` вызывается только в своих проверках; регистрации
и команды создания организации в `apps/api/src` нет.

## Что сделать

### 1. Логика — `apps/api/src/db/bootstrap-run.ts`

```
export type BootstrapRunInput = Readonly<{
  tenantName: string;
  email: string;
  password: string;
  defaultLocale?: string;
}>;

export type BootstrapRunDeps = Readonly<{
  connect: () => Promise<SqlClient & { release(): void }>;
  hashPassword: (password: string) => Promise<string>;
  generateIds: () => BootstrapIds;
  generateDomain: () => string;
}>;

export type BootstrapRunResult = Readonly<{ tenantId: string; domain: string }>;

export const BOOTSTRAP_MAX_ATTEMPTS = 5;

export async function runBootstrap(
  input: BootstrapRunInput,
  deps: BootstrapRunDeps,
): Promise<Result<BootstrapRunResult, ValidationError>>;
```

Порядок:

1. Хеш пароля — `deps.hashPassword` **один раз**, до попыток.
2. Попытка: новые `deps.generateIds()` и `deps.generateDomain()`, затем `buildBootstrapPlan`.
   Отказ плана (неверное название, почта, пароль по политике, локаль) — вернуть его как есть,
   **в базу не подключаться**. Проверка плана идёт до первого `connect`.
3. Одна транзакция: `BEGIN`;
   `SELECT set_config('app.tenant_id', $1, true)` с `tenantId` из плана — как в
   `transaction.ts`, чтобы вставки прошли политики `FORCE ROW LEVEL SECURITY`
   и без роли суперпользователя; затем пять вставок плана **по порядку и с их параметрами**;
   `COMMIT`. Любая ошибка — `ROLLBACK`, соединение освобождается в любом случае.
4. Ошибка PostgreSQL `23505` по ограничению `tenant_domains_pkey` — адрес уже занят:
   новая попытка с **новыми** адресом и идентификаторами. Не больше `BOOTSTRAP_MAX_ATTEMPTS`
   попыток; исчерпаны — `{ field: 'domain', reason: 'exhausted' }`.
5. Любая другая ошибка базы — пробросить исключение без повторов.
6. Успех — `{ tenantId, domain }`.

### 2. Команда — `apps/api/src/db/bootstrap-cli.ts`

- Подключение — клиент `pg` к `MIGRATION_DATABASE_URL`; нет ключа — ошибка и выход с кодом 1.
- `BOOTSTRAP_TENANT_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, необязательный `BOOTSTRAP_DEFAULT_LOCALE` —
  из окружения.
- **Пароль — только из стандартного ввода**, первая строка без завершающего перевода строки.
  Не из окружения и не из аргументов: их видно в списке процессов и истории оболочки.
- `hashPassword` — из `password-auth.ts` с параметрами `passwordAuthenticationOptionsFromEnvironment()`;
  `generateIds` — три `generateUlid()` из `@krona/core`; `generateDomain` —
  `generateTenantDomain(crypto.randomInt)`.
- Успех — одна строка JSON `{"level":"info","message":"tenant_bootstrapped","tenantId":…,"domain":…}`,
  код 0. Отказ плана — `{"level":"error","message":"bootstrap_rejected","field":…,"reason":…}`, код 1.
  **Пароль, хеш и почта не выводятся никогда.**
- В `apps/api/package.json` — скрипт `"db:bootstrap": "node dist/db/bootstrap-cli.js"`.

## Чего не делать

- `buildBootstrapPlan` и его проверки не менять.
- HTTP-маршрут регистрации не делать — это отдельное решение (капча, письма, тарифы).
- Роль `krona_app` для вставок не использовать и суперпользователя не требовать.

Ревьюер выполнит команду на свежей базе домашнего сервера и войдёт созданным администратором.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. Поддельный клиент запоминает запросы.
Закрепить:

- **главное**: первым запросом после `BEGIN` идёт `set_config('app.tenant_id', …, true)`
  с `tenantId` той же попытки, затем пять вставок в порядке плана, затем `COMMIT`;
- отказ плана (пароль не по политике) — результат с отказом, `connect` **не вызывался**;
- `23505` по `tenant_domains_pkey` на первой попытке — вторая попытка с другим адресом
  **и** другими идентификаторами, первая откатана, результат — данные второй;
- пять таких отказов подряд — `{ field: 'domain', reason: 'exhausted' }`, ровно пять попыток;
- `23505` по другому ограничению и любая иная ошибка — исключение, `ROLLBACK`, без повтора;
- `hashPassword` вызван ровно один раз при нескольких попытках;
- `release` вызывается после каждой попытки, в том числе неудачной;
- в выводе команды нет пароля, хеша и почты (проверка по тексту строки результата).

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/bootstrap-executor`
- **Что сделано:**
  1. Логика выполнения плана создания организации в [bootstrap-run.ts](../../../apps/api/src/db/bootstrap-run.ts):
     - Экспортированы типы `BootstrapRunInput`, `BootstrapRunDeps`, `BootstrapRunResult`, константа `BOOTSTRAP_MAX_ATTEMPTS = 5` и функция `runBootstrap`.
     - Хеширование пароля через `deps.hashPassword(input.password)` выполняется ровно один раз до начала цикла попыток.
     - Проверка поддерживаемости локали: если `defaultLocale` передан, проверяется его валидность и поддержка через `Intl.DateTimeFormat.supportedLocalesOf`; неподдерживаемая или некорректная локаль сразу возвращает `ValidationError` с `{ field: 'defaultLocale', reason: 'invalid_value' }` без вызова `deps.connect()`.
     - Цикл не более `BOOTSTRAP_MAX_ATTEMPTS` (5) попыток:
       - На каждой попытке генерируются новые идентификаторы через `deps.generateIds()` и новый адрес организации через `deps.generateDomain()`.
       - Вызывается `buildBootstrapPlan(...)`. При любом отказе плана (название организации, домен, почта, политика пароля, локаль) отказ немедленно возвращается без подключения к базе данных.
       - Открывается соединение `const client = await deps.connect()`.
       - Выполняется транзакция: `BEGIN`, затем `SELECT set_config('app.tenant_id', $1, true)` с `tenantId` из плана текущей попытки для прохождения политик `FORCE ROW LEVEL SECURITY` без прав суперпользователя.
       - Последовательно и строго по порядку выполняются 5 вставок плана с их параметрами (`tenants`, `tenant_domains`, `roles`, `users`, `user_roles`).
       - Выполняется `COMMIT`, возвращается `ok({ tenantId, domain })`.
       - При ошибке базы данных выполняется `ROLLBACK`, соединение гарантированно освобождается через `client.release()` в блоке `finally`.
       - Если ошибка PostgreSQL `23505` по ограничению `tenant_domains_pkey` (домен уже занят) — транзакция откатана, соединение освобождено, начинается новая попытка со свежими идентификаторами и адресом. При исчерпании 5 попыток возвращается `err(new ValidationError({ field: 'domain', reason: 'exhausted' }))`.
       - Любая иная ошибка базы данных (включая `23505` по другим ограничениям, напр. `users_email_key`) — пробрасывается с отменой транзакции без повторов.
  2. Команда CLI [bootstrap-cli.ts](../../../apps/api/src/db/bootstrap-cli.ts):
     - Чтение `MIGRATION_DATABASE_URL` из окружения; при отсутствии ключа — вывод сообщения об ошибке и выход с кодом 1.
     - Параметры `BOOTSTRAP_TENANT_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, необязательный `BOOTSTRAP_DEFAULT_LOCALE` считываются из окружения.
     - **Пароль считывается строго из стандартного ввода (stdin)** (функция `readPasswordFromStdin` считывает первую строку через `node:readline` со снятием завершающих переводов строки), не попадая в аргументы командной строки или окружение.
     - `hashPassword` использует параметры `passwordAuthenticationOptionsFromEnvironment()`.
     - `generateIds` генерирует три независимых канонических ULID через `generateUlid()` из `@krona/core`.
     - `generateDomain` использует `generateTenantDomain((max) => randomInt(max))` из `@krona/core` с криптографическим генератором `node:crypto.randomInt`.
     - Пул соединений `createDatabasePool(migrationDatabaseUrl)` создаётся к `MIGRATION_DATABASE_URL` и закрывается в блоке `finally`.
     - При успехе в `stdout` выводится одна строка JSON `{"level":"info","message":"tenant_bootstrapped","tenantId":…,"domain":…}`, код 0.
     - При отказе плана выводится одна строка JSON `{"level":"error","message":"bootstrap_rejected","field":…,"reason":…}`, код 1.
     - **Строгий инвариант конфиденциальности:** пароль, хеш пароля и почта никогда не выводятся в терминал/логи.
  3. Экспорты в [apps/api/src/index.ts](../../../apps/api/src/index.ts):
     - Экспортированы `BOOTSTRAP_MAX_ATTEMPTS`, `runBootstrap` и связанные типы.
  4. Скрипт в [apps/api/package.json](../../../apps/api/package.json):
     - Добавлен скрипт `"db:bootstrap": "node dist/db/bootstrap-cli.js"`.
  5. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал исключительно в `apps/api/src/**` и строке `scripts` в `apps/api/package.json`.
     - Файлы тестов не исследовались и не изменялись.
  6. Оркестрация двумя моделями:
     - Первый коммит поверхности (сигнатуры с throw 'не реализовано') опубликован и запушен в ветку `pair3/bootstrap-executor` как сигнал тестеру.
     - Черновик полной реализации подготовлен Flash (high), затем проведён аудит краевых случаев, инвариантов и чистоты кода с моделью Gemini Pro (high).
- **Статус гейта:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок)
  - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
  - `npm test` (`vitest run`) — **ПРОЙДЕН** (в т.ч. 22/22 в `bootstrap-run.test.ts` и 70/70 в `bootstrap-plan.test.ts`)
  - `npm run test:boundaries` — **ПРОЙДЕН** (4 из 4)
  - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно)
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

### 1. Что покрыто тестами (`apps/api/tests/bootstrap-run.test.ts`)
- **Поверхность и целостность экспортов:**
  - Экспорт функции `runBootstrap` из модуля `apps/api/src/db/bootstrap-run.ts` и её реэкспорт из `apps/api/src/index.ts`.
  - Экспорт константы `BOOTSTRAP_MAX_ATTEMPTS = 5` из модуля и её реэкспорт из `apps/api/src/index.ts`.
  - Наличие и корректность скрипта `"db:bootstrap": "node dist/db/bootstrap-cli.js"` в `apps/api/package.json`.
- **Порядок запросов и транзакция (главное требование):**
  - Ровно одна транзакция: `BEGIN` -> первым запросом `SELECT set_config('app.tenant_id', $1, true)` с `tenantId` текущей попытки и `is_local = true` -> 5 вставок плана строго в порядке (`tenants`, `tenant_domains`, `roles`, `users`, `user_roles`) с их параметрами -> `COMMIT`.
  - Защита от мутаций: `set_config` обязан использовать `is_local = true` (никогда не `false`), иначе настройки протекут за границы транзакции.
  - Защита от мутаций: параметр `tenantId` в `set_config` обязан строго совпадать с `tenantId` текущей попытки плана (не чужой ID).
  - Хеширование пароля `deps.hashPassword` вызывается ровно один раз до подключения к базе данных.
  - Значение `defaultLocale` по умолчанию разрешается в `'ru-RU'`, если оно не передано во входных данных.
- **Отказ плана до подключения к базе данных:**
  - Пароль короче 12 символов (нарушение политики) немедленно возвращает `ValidationError` (`field: 'password'`), метод `deps.connect()` **не вызывается**.
  - Невалидный адрес электронной почты возвращает `ValidationError` (`field: 'email'`), метод `deps.connect()` **не вызывается**.
  - Пустое или состоящее из пробелов имя организации возвращает `ValidationError` (`field: 'tenantName'`), метод `deps.connect()` **не вызывается**.
  - Неподдерживаемая локаль возвращает `ValidationError` (`field: 'defaultLocale'`), метод `deps.connect()` **не вызывается**.
- **Повтор попыток при коллизии PostgreSQL 23505 `tenant_domains_pkey`:**
  - При ошибке `23505` по ограничению `tenant_domains_pkey` на первой попытке: транзакция откатывается (`ROLLBACK`), клиент соединения освобождается (`release()`), запускается вторая попытка с **новым** адресом организации и **новыми** идентификаторами.
  - Хеширование пароля повторно не вызывается.
  - Успешный результат возвращает `tenantId` и `domain` второй попытки.
  - Исчерпание попыток: 5 коллизий подряд приводят к результату `{ field: 'domain', reason: 'exhausted' }` ровно после 5 попыток.
- **Неповторяемые ошибки и безопасность транзакций:**
  - Ошибка PostgreSQL `23505` по иному ограничению (например, `users_email_key` или `tenants_pkey`) приводит к `ROLLBACK`, освобождению соединения `release()` и пробросу ошибки без повторов.
  - Любая общая ошибка БД приводит к `ROLLBACK`, освобождению соединения `release()` и пробросу ошибки.
  - Соединение гарантированно освобождается (`release()`), даже если ошибка произошла во время выполнения `set_config`.
- **Безопасность вывода CLI команды:**
  - В строке успешного JSON-вывода (`message: "tenant_bootstrapped"`) гарантированно отсутствуют пароль, хеш пароля и адрес электронной почты.
  - В строке JSON-вывода отказа (`message: "bootstrap_rejected"`) гарантированно отсутствуют пароль, хеш пароля и адрес электронной почты.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**` ([bootstrap-run.test.ts](../../../apps/api/tests/bootstrap-run.test.ts)).
- Реализация (`apps/api/src/**`) и скрипты `apps/api/package.json` тестировщиком не изменялись.

### 3. Статус гейта
- `npm run lint` — **ОК** (0 ошибок)
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок)
- `npm test` (`vitest run`) — **ОК** (171 test files passed, 1 skipped, 6304 passed, 0 failures; в т.ч. 22/22 в `bootstrap-run.test.ts`)
- `npm run test:boundaries` — **ОК** (4 из 4)
- `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все требования спецификации FND-API-45 выполнены в точности.
Гейт полностью зелёный (0 ошибок, 0 фейлов).
Задача перенесена в `agents/pair3/done/`.

