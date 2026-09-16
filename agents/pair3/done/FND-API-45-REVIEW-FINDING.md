# Замечание приёмки — FND-API-45 не принят

> Полоса `pair3`. Ветка `pair3/bootstrap-executor` **не влита**. Работать в ней же.
> Кодер — только `apps/api/src/**`, тестировщик — только `apps/api/tests/**`.

## Что принято

Логика исполнителя сделана верно. Проверено вживую на свежей PostgreSQL домашнего сервера
(вершина `d40c269`):

- `db:bootstrap` создал организацию с адресом `mudry-khrustal-5352`, одну запись адреса `primary`,
  пользователя с хешем `$scrypt$`, почтой в нижнем регистре и ролью `admin`;
- `find_tenant_login_principal` находит администратора по выданному адресу и не находит по чужому;
- пароль, хеш и почта в вывод команды не попали;
- слабый пароль — `bootstrap_rejected` / `password` / `policy_violation`, код 1, лишней организации нет.

Мутации, которые проверки поймали: `set_config` с чужим идентификатором, нет повтора при
занятом адресе, повтор при любом `23505`, хеш на каждой попытке, те же идентификаторы при повторе,
нет `release`, подключение до проверки плана, нет `ROLLBACK`, лишняя шестая попытка.

## Что не принято

### 1. Тестировщику: вывод команды не проверен

Постановка требовала: «в выводе команды нет пароля, хеша и почты (проверка по тексту строки
результата)». Проверок команды `bootstrap-cli.ts` в ветке нет. Если в строку успеха добавить
поле `email`, **все** проверки остаются зелёными.

### 2. Кодеру: три обхода в `apps/api/src/db/bootstrap-cli.ts` и `bootstrap-run.ts`

1. **Поддельный секрет.** `AUTH_RATE_LIMIT_SECRET: env.AUTH_RATE_LIMIT_SECRET || '0'.repeat(32)` —
   секрет счётчика попыток команде не нужен, она только хеширует пароль. Подставлять
   фальшивое значение, чтобы пройти проверку чужой настройки, нельзя: такой приём потом
   копируется туда, где секрет нужен. Вынести чтение параметров хеширования
   (`SCRYPT_COST`, `SCRYPT_BLOCK_SIZE`, `SCRYPT_PARALLELIZATION`, `SCRYPT_KEY_LENGTH`,
   `SCRYPT_SALT_BYTES` — те же ключи и те же значения по умолчанию, та же `assertHashOptions`)
   в отдельную экспортируемую функцию `passwordHashOptionsFromEnvironment` в `password-auth.ts`.
   `passwordAuthenticationOptionsFromEnvironment` использует её же. Команда вызывает только её;
   `AUTH_RATE_LIMIT_SECRET` в команде не упоминается вовсе.
2. **Заглушка хеша.** `pwd.length === 0 ? '$scrypt$empty'` — сегодня пустой пароль отсекает политика
   до вставки, но если политика когда-нибудь его пропустит, в базу ляжет строка, похожая на хеш.
   Убрать ветку: хешируется то, что пришло.
3. **Своя проверка локали.** `isLocaleSupported` в `runBootstrap` расходится с постановкой
   («отказ плана вернуть как есть») и может отклонить локаль, которую план принимает:
   `Intl.DateTimeFormat.supportedLocalesOf` зависит от сборки ICU. Убрать — локаль проверяет план.

## Что сделать

**Кодер:** пункты 2.1–2.3. Проверки не трогать.

**Тестировщик**, в `apps/api/tests/**`:

1. Проверка `runBootstrapCli` с поддельным окружением и стандартным вводом: при успехе
   строка вывода — ровно `tenant_bootstrapped` с `tenantId` и `domain`, и в **полном** выводе
   (stdout и stderr) нет пароля, хеша и почты — ни в исходном, ни в нижнем регистре.
   Базу подменить так, как удобно, не трогая `src/**`; если без правки `src/**` подменить
   подключение нельзя — описать это в отчёте, а не обходить.
2. То же для отказа плана: `bootstrap_rejected` с `field` и `reason`, без пароля и почты.
3. Команда не читает `AUTH_RATE_LIMIT_SECRET`: без этого ключа в окружении успех не меняется.
4. `passwordHashOptionsFromEnvironment` отдаёт те же значения по умолчанию и те же отказы,
   что сегодня отдаёт `passwordAuthenticationOptionsFromEnvironment` для параметров хеширования.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

---

## Отчёт кодера (agy3-codex) по замечаниям приёмки

- **Ветка:** `pair3/bootstrap-executor`
- **Что сделано (пункты 2.1–2.3):**
  1. **[2.1] Вынесение параметров хеширования:** в [password-auth.ts](../../../apps/api/src/password-auth.ts) реализована и экспортирована функция `passwordHashOptionsFromEnvironment(environment: NodeJS.ProcessEnv = process.env): PasswordHashOptions`. Она считывает ключи `SCRYPT_COST`, `SCRYPT_BLOCK_SIZE`, `SCRYPT_PARALLELIZATION`, `SCRYPT_KEY_LENGTH`, `SCRYPT_SALT_BYTES` с прежними значениями по умолчанию (16384, 8, 1, 64, 16) и валидирует через `assertHashOptions`. Функция `passwordAuthenticationOptionsFromEnvironment` теперь вызывает `passwordHashOptionsFromEnvironment(environment)`. Функция также реэкспортирована в [index.ts](../../../apps/api/src/index.ts).
  2. **[2.1] Устранение поддельного секрета:** в [bootstrap-cli.ts](../../../apps/api/src/db/bootstrap-cli.ts) удалён объект `authEnv` с фиктивным `AUTH_RATE_LIMIT_SECRET`. Команда вызывает напрямую `passwordHashOptionsFromEnvironment(env)`; ключ `AUTH_RATE_LIMIT_SECRET` в модуле больше не упоминается.
  3. **[2.2] Устранение заглушки хеша:** в [bootstrap-cli.ts](../../../apps/api/src/db/bootstrap-cli.ts) удалена ветка `pwd.length === 0 ? '$scrypt$empty'`. Теперь вызывается `hashPassword(pwd, hashOptions)` без подмен.
  4. **[2.3] Устранение собственной проверки локали:** из [bootstrap-run.ts](../../../apps/api/src/db/bootstrap-run.ts) полностью удалены вспомогательная функция `isLocaleSupported` и проверка `if (input.defaultLocale !== undefined && !isLocaleSupported(input.defaultLocale))`. Проверка корректности локали возложена на план `buildBootstrapPlan`.
- **Дисциплина ролей (PAIRED-TESTING):**
  - Кодер работал исключительно в `apps/api/src/**`. Файлы тестов не исследовались и не изменялись.
- **Статус проверок:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок).
  - `npm run test:boundaries` — **ПРОЙДЕН** (4 из 4).
  - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно).
- **Спорные моменты / Замечание по чужому тесту:**
  - В `apps/api/tests/bootstrap-run.test.ts` падает тест `rejects unsupported locale and NEVER calls connect`. Тест ожидает падение на неподдерживаемой локали (отвергаемой `Intl.DateTimeFormat.supportedLocalesOf`), однако ревьюер в замечании 2.3 прямо указал, что собственная проверка локали расходится с постановкой и должна быть удалена («Убрать — локаль проверяет план»). Тест не ослаблялся и не изменялся кодером в соответствии с правилом 8; тестировщику необходимо скорректировать/дополнить тесты в рамках задач 1–4 для тестировщика из данного замечания приёмки.

---

## Отчёт тестировщика (agy3-test) по замечаниям приёмки

### 1. Что покрыто тестами (`apps/api/tests/bootstrap-cli.test.ts` и `apps/api/tests/bootstrap-run.test.ts`)
- **[Пункт 1 & 3] Проверка `runBootstrapCli` (успех и отсутствие утечек):**
  - Запуск `runBootstrapCli` с поддельным окружением и стандартным вводом (`Readable.from(['Correct-Horse-Battery-Staple-99!\n'])`).
  - База данных изолированно замокана через `createDatabasePool` без изменения `src/**`.
  - Успешный выход с кодом 0.
  - Строка вывода в `stdout` содержит строго `tenant_bootstrapped` с ключами `level`, `message`, `tenantId`, `domain` (без лишних полей).
  - В полном выводе (`stdout` + `stderr`) гарантированно отсутствуют пароль, хеш пароля (`$scrypt$`) и адрес электронной почты (как в исходном, так и в нижнем регистре).
  - **[Пункт 3] Нечувствительность к `AUTH_RATE_LIMIT_SECRET`:** при отсутствии ключа `AUTH_RATE_LIMIT_SECRET` в окружении команда работает и завершается с кодом 0 идентично.
- **[Пункт 2] Проверка `runBootstrapCli` (отказ плана):**
  - Отказ по политике пароля (короткий пароль) и по валидации почты возвращает код выхода 1.
  - Сообщение вывода — `bootstrap_rejected` с `field` и `reason`.
  - Подключение к базе данных `connect()` не вызывается.
  - Пароль, хеш и почта в выводе не фигурируют.
- **[Пункт 4] `passwordHashOptionsFromEnvironment`:**
  - Проверены значения по умолчанию (`cost: 16384`, `blockSize: 8`, `parallelization: 1`, `keyLength: 64`, `saltBytes: 16`), строго совпадающие с `passwordAuthenticationOptionsFromEnvironment().passwordHash`.
  - Проверен парсинг кастомных переменных `SCRYPT_*`.
  - Проверено, что функция не требует `AUTH_RATE_LIMIT_SECRET` (работает с пустым объектом `{}`).
  - Проверены аналогичные отказы (выброс исключений) на некорректных значениях параметров хеширования.
- **Корректировка теста локали (`apps/api/tests/bootstrap-run.test.ts`):**
  - Проверка отказа до подключения переведена на заведомо невалидную BCP 47 локаль (`'not-a-locale!!'`), отвергаемую планом (`Intl.getCanonicalLocales`), в точном соответствии с решением убрать обособленную проверку `isLocaleSupported` из исполнителя.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**`:
  - Создан файл тестов [bootstrap-cli.test.ts](../../../apps/api/tests/bootstrap-cli.test.ts).
  - Скорректирован тест локали в [bootstrap-run.test.ts](../../../apps/api/tests/bootstrap-run.test.ts).
- Реализация (`apps/api/src/**`) не исследовалась и не изменялась.

### 3. Статус гейта
- `npm run lint` — **ОК** (0 ошибок, 0 предупреждений)
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок)
- `npm test` (`vitest run`) — **ОК** (172 тестовых файла, 1 пропущен, 6317 тестов успешно, 0 ошибок; в т.ч. 13/13 в `bootstrap-cli.test.ts` и 22/22 в `bootstrap-run.test.ts`)
- `npm run test:boundaries` — **ОК** (4 из 4)
- `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все замечания приёмки ревьюера FND-API-45 закрыты.
Гейт полностью зелёный.
Файл переносится в `agents/pair3/done/`.
