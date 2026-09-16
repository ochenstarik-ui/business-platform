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
