# FND-API-46 — где живёт секрет второго фактора

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/mfa-secret-store`.
> Кодер — только `apps/api/src/**` и `apps/api/migrations/**`,
> тестировщик — только `apps/api/tests/**`.

## Зачем

Ядро второго фактора готово: `generateTotpSecret`, `verifyTotp` и защита от повторного приёма
кода (FND-CORE-28), а также расчёт «обязателен ли второй фактор сейчас» (FND-CORE-29).
Флаги организации `tenants.mfa_required` и `mfa_required_since` лежат в базе с FND-API-42.

Не хватает самого хранилища: **где лежит секрет пользователя и какой шаг кода уже был принят**.
Без него второй фактор нельзя ни подключить, ни проверить.

Владелец решил 2026-09-15: пользователь включает второй фактор сам, администратор может
потребовать его для организации и **сбросить у отдельного пользователя**.

Проверено поиском: `user_mfa`, `mfa_secret`, `totp_secret`, `last_used_step` в миграциях и коде
не встречаются. Последняя миграция — `202609160020`.

## Что сделать

### 1. Миграция `202609160030_user_mfa` (только добавление)

Таблица `user_mfa`:

- `tenant_id VARCHAR(26) NOT NULL`, `user_id VARCHAR(26) NOT NULL`;
- `PRIMARY KEY (tenant_id, user_id)` — один секрет на пользователя;
- внешний ключ `(tenant_id, user_id)` → `users (tenant_id, id)` (у `users` есть `UNIQUE (tenant_id, id)`);
- `secret_ciphertext TEXT NOT NULL` — шифрованный секрет, открытым его не хранить;
- `confirmed_at TIMESTAMPTZ NULL` — пока `NULL`, подключение не завершено и вход по этому
  секрету не пускает;
- `last_used_step BIGINT NULL` — последний принятый шаг времени, защита от повторного кода;
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.

Дальше как у `tenant_domains` (FND-API-42): `ENABLE` и `FORCE ROW LEVEL SECURITY`,
политика `tenant_isolation` с `current_tenant_id()` в `USING` и `WITH CHECK`,
`GRANT SELECT, INSERT, UPDATE, DELETE ON user_mfa TO krona_app`.

`down`: удалить таблицу и строку версии. Обе части в `BEGIN;` … `COMMIT;`.
Функции `find_login_principals` и `find_tenant_login_principal` не трогать.

### 2. Хранилище — новый файл `apps/api/src/mfa-secret-store.ts`

```
export type MfaSecretRecord = Readonly<{
  secret: string;
  confirmedAt: Date | null;
  lastUsedStep: number | null;
}>;

export class MfaSecretStore {
  constructor(transaction: ApplicationTransaction, encryptionSecret: string);
  startEnrollment(tenantId: string, userId: string, secret: string): Promise<void>;
  confirmEnrollment(tenantId: string, userId: string, step: number): Promise<void>;
  get(tenantId: string, userId: string): Promise<MfaSecretRecord | null>;
  markUsed(tenantId: string, userId: string, step: number): Promise<void>;
  reset(tenantId: string, userId: string): Promise<void>;
}
```

- **Шифрование — тем же приёмом, что refresh-токены в `session.ts`**, не изобретать свой:
  ключ `sha256` от секрета, `aes-256-gcm`, случайный 12-байтовый вектор, хранится
  `вектор + тег + шифртекст` в `base64url`. Секрет короче 32 байт — в конструкторе
  `throw new Error('MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes')`.
- Ключ окружения — **новый**, `MFA_SECRET_ENCRYPTION_KEY`; добавить его в `apps/api/.env.example`
  рядом с прочими секретами. Читать его в `startApi`, как читаются остальные.
- Все запросы — через `ApplicationTransaction` с контекстом арендатора, как это делают
  существующие службы (например `ContactsService`). Свой пул и свой `set_config` не заводить:
  строки должны отбираться политикой изоляции, а не условием в тексте запроса.
- `startEnrollment` — вставка или замена строки того же пользователя: новый шифртекст,
  `confirmed_at = NULL`, `last_used_step = NULL`. Начатое заново подключение обнуляет прежнее.
- `confirmEnrollment` — `confirmed_at = CURRENT_TIMESTAMP` и `last_used_step = step`
  **только если** `confirmed_at IS NULL`.
- `markUsed` — переставляет `last_used_step` **только вперёд**:
  `WHERE ... AND (last_used_step IS NULL OR last_used_step < $step)`.
- `get` — расшифровывает секрет; строки нет — `null`.
- `reset` — удаляет строку (это и есть сброс администратором).

## Чего не делать

- Шаг входа со вторым фактором, HTTP-маршруты, экраны, коды восстановления — не делать.
- `verifyTotp` не вызывать: хранилище не решает, верен ли код.
- `session.ts` и вход не трогать.

Ревьюер применит миграцию на свежей базе домашнего сервера и проверит изоляцию.

## Тестировщику

Проверки по тексту задачи, не подглядывая в реализацию. База — поддельный клиент,
запоминающий запросы. Закрепить:

- **главное**: секрет не уходит в базу открытым — в параметрах запроса нет исходной строки
  секрета, а `get` после `startEnrollment` возвращает её же (полный оборот);
- один и тот же секрет, записанный дважды, даёт **разный** шифртекст (случайный вектор);
- испорченный шифртекст (изменённый байт) — расшифровка не проходит, ошибка наружу,
  а не молчаливый мусор;
- `markUsed` с шагом меньше или равным сохранённому не меняет строку: в тексте запроса есть
  условие сравнения с `last_used_step`;
- `confirmEnrollment` не подтверждает уже подтверждённый секрет (условие `confirmed_at IS NULL`);
- `startEnrollment` поверх подтверждённого секрета обнуляет `confirmed_at` и `last_used_step`;
- `reset` удаляет строку;
- ключ короче 32 байт — исключение в конструкторе; ровно 32 — работает;
- текстовые проверки миграции: `FORCE ROW LEVEL SECURITY`, политика `tenant_isolation`
  с `current_tenant_id()` в обоих местах, составной первичный ключ, внешний ключ на
  `users (tenant_id, id)`, права для `krona_app`, `find_login_principals`
  и `find_tenant_login_principal` не удаляются.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта
(`../../../apps/api/...`).

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/mfa-secret-store`
- **Что сделано:**
  1. Миграция базы данных `202609160030_user_mfa`:
     - Создана таблица `user_mfa` в [202609160030_user_mfa.up.sql](../../../apps/api/migrations/202609160030_user_mfa.up.sql): первичный составной ключ `(tenant_id, user_id)`, внешний ключ `(tenant_id, user_id) REFERENCES users (tenant_id, id)`, шифрованный секрет `secret_ciphertext TEXT NOT NULL`, `confirmed_at TIMESTAMPTZ NULL`, `last_used_step BIGINT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
     - Настроена изоляция: `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, политика `tenant_isolation` с `current_tenant_id()` в `USING` и `WITH CHECK`.
     - Выданы права `GRANT SELECT, INSERT, UPDATE, DELETE ON user_mfa TO krona_app`.
     - Фиксация версии `202609160030` в `schema_migrations`.
     - В [202609160030_user_mfa.down.sql](../../../apps/api/migrations/202609160030_user_mfa.down.sql): удаление таблицы `user_mfa` и удаление записи из `schema_migrations`. Обе части обрамлены в транзакционные блоки `BEGIN; ... COMMIT;`. Существующие функции не затрагивались.
  2. Хранилище секрета второго фактора `MfaSecretStore` в [mfa-secret-store.ts](../../../apps/api/src/mfa-secret-store.ts):
     - Экспортирован тип `MfaSecretRecord` и класс `MfaSecretStore`.
     - Проверка длины секрета шифрования в конструкторе: если меньше 32 байт, выбрасывается `Error('MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes')`. 32 байта и более — принимаются без ошибок.
     - Симметричное шифрование `aes-256-gcm`: ключ вычисляется как sha256-хеш от секрета (`createHash('sha256').update(secretBytes).digest()`), для каждой записи генерируется случайный 12-байтовый вектор инициализации (`randomBytes(12)`). Формат хранения — `вектор + тег аутентификации + шифртекст` в `base64url`.
     - Метод `startEnrollment(tenantId, userId, secret)`: шифрует секрет с новым случайным вектором и выполняет upsert `INSERT INTO user_mfa ... ON CONFLICT (tenant_id, user_id) DO UPDATE SET secret_ciphertext = EXCLUDED.secret_ciphertext, confirmed_at = NULL, last_used_step = NULL`. Повторный вызов обнуляет `confirmed_at` и `last_used_step`. Исходный секрет в открытом виде в базу и SQL-параметры не попадает.
     - Метод `confirmEnrollment(tenantId, userId, step)`: обновляет `confirmed_at = CURRENT_TIMESTAMP` и `last_used_step = step` с условием `WHERE user_id = $1 AND confirmed_at IS NULL`. Не подтверждает повторно уже подтверждённый секрет.
     - Метод `get(tenantId, userId)`: считывает запись по `user_id`. Если строки нет — возвращает `null`. При наличии — валидирует и расшифровывает шифртекст. Если шифртекст повреждён (изменён байт), алгоритм GCM выбрасывает ошибку наружу, предотвращая возвращение мусора. Возвращает объект `MfaSecretRecord` с `secret`, `confirmedAt: Date | null`, `lastUsedStep: number | null`.
     - Метод `markUsed(tenantId, userId, step)`: продвигает `last_used_step` только вперёд с условием `WHERE user_id = $1 AND (last_used_step IS NULL OR last_used_step < $2)`.
     - Метод `reset(tenantId, userId)`: удаляет запись через `DELETE FROM user_mfa WHERE user_id = $1`.
     - Все запросы выполняются через `ApplicationTransaction` с контекстом арендатора (`runWithRequestContext`); фильтрация строк по `tenant_id` обеспечивается политикой изоляции PostgreSQL RLS, а не дополнительным условием в тексте запроса.
  3. Конфигурация окружения и запуск API:
     - В [apps/api/.env.example](../../../apps/api/.env.example) добавлен ключ `MFA_SECRET_ENCRYPTION_KEY=`.
     - В [apps/api/src/server.ts](../../../apps/api/src/server.ts) в `startApi`: считывание и проверка обязательности `MFA_SECRET_ENCRYPTION_KEY` (выбрасывает `MFA_SECRET_ENCRYPTION_KEY is required` при отсутствии или пустом значении), инстанцирование `MfaSecretStore`, передача в опции `createApiServer`.
  4. Экспорты:
     - В [apps/api/src/index.ts](../../../apps/api/src/index.ts) добавлены экспорты `MfaSecretStore` и `MfaSecretRecord`.
  5. Проверки изоляции:
     - В [apps/api/src/db/isolation-test.ts](../../../apps/api/src/db/isolation-test.ts) добавлена таблица `user_mfa` в проверку RLS (`relrowsecurity AND relforcerowsecurity`).
  6. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал исключительно в `apps/api/src/**`, `apps/api/migrations/**`, `apps/api/.env.example`.
     - Файлы тестов `apps/api/tests/**` не исследовались и не изменялись.
  7. Оркестрация:
     - Поверхность опубликована первым коммитом и запушена в ветку `pair3/mfa-secret-store` как сигнал тестеру.
     - После публикации тестов тестировщиком ветка синхронизирована, реализация доведена до полного соответствия спецификации и чистоты кода.
- **Статус гейта:**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок)
  - `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
  - `npm test` (`vitest run`) — **ПРОЙДЕН** (включая 19/19 тестов в `mfa-secret-store.test.ts`, 47/47 в `module-host-env.test.ts`, 20/20 в `serve-admin.test.ts`, суммарно 6336 тестов во всей кодовой базе)
  - `npm run build` (`turbo run build`) — **ПРОЙДЕН** (все 15 пакетов собраны успешно)
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

### 1. Что покрыто тестами (`apps/api/tests/mfa-secret-store.test.ts`)
- **Проверки миграции `202609160030_user_mfa`:**
  - Наличие файлов миграции `up` и `down`, обрамление в транзакционные блоки `BEGIN; ... COMMIT;`.
  - Создание таблицы `user_mfa`: типы колонок `tenant_id VARCHAR(26) NOT NULL`, `user_id VARCHAR(26) NOT NULL`, `PRIMARY KEY (tenant_id, user_id)`, `FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id)`, `secret_ciphertext TEXT NOT NULL`, `confirmed_at TIMESTAMPTZ NULL`, `last_used_step BIGINT NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
  - Изоляция арендаторов: `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, политика `tenant_isolation` с `current_tenant_id()` в `USING` и `WITH CHECK`.
  - Выдача прав: `GRANT SELECT, INSERT, UPDATE, DELETE ON user_mfa TO krona_app`.
  - Фиксация версии `202609160030` в `schema_migrations` в `up` и удаление в `down`.
  - Неприкосновенность существующих функций `find_login_principals` и `find_tenant_login_principal` (не удаляются и не изменяются).
- **Конфигурация окружения и валидация ключа шифрования:**
  - Наличие переменной `MFA_SECRET_ENCRYPTION_KEY` в `apps/api/.env.example`.
  - Валидация длины ключа шифрования в конструкторе `MfaSecretStore`: отклонение ключей короче 32 байт с точным сообщением `MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes` (в т.ч. проверка мультибайтовых UTF-8 строк).
  - Успешная инициализация с ключами ровно 32 байта и длиннее (в т.ч. UTF-8).
  - Защита старта API (`startApi`): отказ при отсутствии или пустом `MFA_SECRET_ENCRYPTION_KEY`.
- **Шифрование и изоляция секретов (`startEnrollment`, `get`):**
  - **Главный инвариант безопасности**: секрет никогда не попадает в параметры SQL-запросов в открытом виде.
  - Полный цикл (roundtrip): `get` после `startEnrollment` корректно расшифровывает и возвращает исходный секрет с `confirmedAt: null`, `lastUsedStep: null`.
  - Случайный вектор инициализации (IV): повторная запись одного и того же секрета дает разный шифртекст в базе.
  - Целостность шифртекста: при повреждении хотя бы одного байта шифртекста `get` выбрасывает исключение алгоритма GCM наружу, исключая возвращение мусора.
  - Поведение при отсутствии записи: `get` возвращает `null`.
- **Подтверждение подключения (`confirmEnrollment`):**
  - Успешное подтверждение при `confirmed_at IS NULL` с установкой текущего времени и переданного шага `step`.
  - Проверка SQL-условия: запрос строго содержит `confirmed_at IS NULL`.
  - Невозможность повторного подтверждения: повторный вызов `confirmEnrollment` на уже подтвержденном секрете не изменяет `confirmed_at` и `last_used_step`.
- **Продвижение шага (`markUsed`):**
  - Перестановка `last_used_step` только вперед: шаг меньше или равный текущему не обновляет строку.
  - Проверка SQL-условия: запрос строго содержит сравнение `(last_used_step IS NULL OR last_used_step < $step)`.
- **Сброс и повторное подключение:**
  - `startEnrollment` поверх подтвержденного секрета обнуляет `confirmed_at` и `last_used_step`.
  - `reset` удаляет строку из таблицы `user_mfa` (`DELETE FROM user_mfa WHERE user_id = $1`), последующий `get` возвращает `null`.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**` ([mfa-secret-store.test.ts](../../../apps/api/tests/mfa-secret-store.test.ts)).
- Реализация (`apps/api/src/**`, `apps/api/migrations/**`, `apps/api/.env.example`) тестировщиком не исследовалась и не изменялась.

### 3. Статус гейта
- `npm run lint` — **ПРОЙДЕН** (0 ошибок)
- `npm run typecheck` (`tsc --build`) — **ПРОЙДЕН** (0 ошибок)
- `npm test` (`vitest run`) — **ПРОЙДЕН** (173 test files passed, 1 skipped, 6336 passed, 0 failures; в т.ч. 19/19 в `mfa-secret-store.test.ts`)
- `npm run build` (`turbo run build`) — **ПРОЙДЕН** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все требования спецификации FND-API-46 выполнены в точности.
Гейт полностью зелёный (0 ошибок, 0 фейлов).
Задача перенесена в `agents/pair3/done/`.

### Возврат ревьюером (FND-API-46-REVIEW-FINDING)

- **Отметка:** реализация принята ревьюером, доработка только в проверках.
- **Статус кодера (agy3-codex):** `src/**` не менялся. Миграция и реализация приняты ревьюером. Влита актуальная `origin/main`. Задача возвращена в `agents/pair3/review/` вместе с `FND-API-46-REVIEW-FINDING.md` для доработки проверок тестировщиком `agy3-test`.
- **Статус тестировщика (agy3-test):**
  - Добавлены проверки повторного подключения (`startEnrollment`) в [mfa-secret-store.test.ts](../../../apps/api/tests/mfa-secret-store.test.ts):
    1. Текст SQL-запроса строго содержит обнуление обоих полей (`confirmed_at = NULL` и `last_used_step = NULL`).
    2. Новый шифртекст в параметрах отличается от прежнего и не равен открытому секрету.
  - Полный гейт `npm run lint && npm run typecheck && npm test && npm run build` пройден (177 файлов тестов, 6716 тестов, 0 фейлов).
  - Задача возвращена в `agents/pair3/done/`.

