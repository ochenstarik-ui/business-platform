# FND-API-55 — таблицы приглашений и передачи владения организацией

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/org-invites-tables`.

Приоритет владельца: **управление организацией — первое**, раньше модулей и раньше оплаты. Это первая задача направления.

## Что не так

В ядре управление организацией написано целиком и покрыто проверками:

- `packages/core/src/organization-invite.ts` — `issueInvite`, `resolveInviteState`, `acceptInvite`, срок жизни приглашения `INVITE_TTL_MS`, предел незакрытых приглашений на один адрес `INVITE_MAX_PENDING_PER_EMAIL`;
- `packages/core/src/ownership-transfer.ts` — `requestOwnershipTransfer`, `resolveOwnershipTransferState`, `applyOwnershipTransfer`, срок `OWNERSHIP_TRANSFER_TTL_MS`;
- `packages/core/src/membership-removal.ts` — `planMembershipRemoval`, `canRemoveMember`;
- `packages/core/src/membership-events.ts` — события членства.

**Хранить всё это негде.** Проверено мной по всем миграциям: таблиц `invites`, `invitations`, `organization_invites`, `memberships`, `members`, `ownership_transfers` — **ни одной**. Есть только `tenants`, `users`, `roles`, `user_roles`.

Следствие: пригласить сотрудника в организацию нельзя. Единственный способ появления пользователя — консольная команда `bootstrap` на сервере. Для продажи это тупик: владелец организации не может завести себе сотрудника.

## Что сделать

Одна пара миграций `apps/api/migrations/202609170020_org_invites.{up,down}.sql` по образцу `202609160010_tenant_domains.up.sql` — тот же стиль, те же средства защиты.

### 1. `invites`

- `id VARCHAR(26) PRIMARY KEY` с `CHECK (id ~ '^[0-9A-HJKMNP-TV-Z]{26}$')` — как сделано в `roles`;
- `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`;
- `email VARCHAR(320) NOT NULL` — адрес приглашаемого;
- `email_lower VARCHAR(320) NOT NULL` — нормализованный адрес для поиска и для предела на адрес. Сравнение адресов в хранилище уже ведётся так (см. миграцию `202609160050_tenant_login_email_lower`), заводить второй способ нельзя;
- `role_id VARCHAR(26) NOT NULL`, связь **составная**: `FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id)` — простая ссылка на `id` позволила бы выдать роль чужого арендатора;
- `invited_by VARCHAR(26) NOT NULL` со связью `FOREIGN KEY (tenant_id, invited_by) REFERENCES users (tenant_id, id)`;
- `state VARCHAR(16) NOT NULL CHECK (state IN ('pending','accepted','revoked','expired'))` — набор состояний взять **из `organization-invite.ts`**, ничего не добавлять от себя; если в ядре состояния названы иначе, победило ядро, а расхождение описать в отчёте;
- `token_hash VARCHAR(255) NOT NULL` — **хранить только отпечаток**, сам опознаватель приглашения в базу не писать. Это то же правило, по которому хранятся тайны 2FA;
- `expires_at TIMESTAMPTZ NOT NULL`, `created_at`, `accepted_at TIMESTAMPTZ NULL`;
- `UNIQUE (tenant_id, id)`;
- частичный уникальный индекс: не более одного незакрытого приглашения на адрес в организации — `CREATE UNIQUE INDEX invites_pending_email_idx ON invites (tenant_id, email_lower) WHERE state = 'pending'`;
- индекс поиска по отпечатку: `(token_hash)`.

### 2. `ownership_transfers`

- `id VARCHAR(26) PRIMARY KEY` с той же проверкой ULID;
- `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`;
- `from_user_id`, `to_user_id VARCHAR(26) NOT NULL`, обе связи **составные** на `users (tenant_id, id)`;
- `CHECK (from_user_id <> to_user_id)` — передача самому себе бессмысленна;
- `state VARCHAR(16) NOT NULL CHECK (...)` — состояния из `ownership-transfer.ts`;
- `expires_at TIMESTAMPTZ NOT NULL`, `created_at`, `resolved_at TIMESTAMPTZ NULL`;
- частичный уникальный индекс: не более одной незакрытой передачи в организации — `WHERE state = 'pending'`;
- `UNIQUE (tenant_id, id)`.

### Для обеих таблиц обязательно

- `ENABLE ROW LEVEL SECURITY` и `FORCE ROW LEVEL SECURITY`;
- политика `tenant_isolation` с `USING (tenant_id = current_tenant_id())` **и** `WITH CHECK (tenant_id = current_tenant_id())`;
- `GRANT SELECT, INSERT, UPDATE, DELETE ... TO krona_app`;
- `INSERT INTO schema_migrations (version) VALUES ('202609170020');` в конце `up`, симметричное удаление в `down`; `down` удаляет таблицы в обратном порядке.

## Границы и правила

- Кодер правит только `apps/api/migrations/**` (и при необходимости `apps/api/src/**`), тестировщик — только `apps/api/tests/**`.
- `packages/core/**` **не трогать**: состояния и правила оттуда читаются глазами и повторяются в `CHECK`. Если набор состояний в ядре не совпадает с предложенным здесь — **прав ядро**, а расхождение описать в отчёте.
- Существующие миграции не менять. Ручки API в этой задаче не делать — они отдельной задачей поверх этих таблиц.
- Прогонять `npx eslint .` по всему хранилищу; задачу проверять точечным прогоном своего файла проверок. Полный `npm test` не запускать.
- Прогонять из основного каталога хранилища `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Проверки

Набор `apps/api/tests/org-invites-tables.test.ts` — текстовые проверки миграции, как в `apps/api/tests/order-amount-breakdown.test.ts`. **Не заводить набор, отключаемый переменной окружения**: такой набор всегда пропускается и ничего не доказывает.

**Важно — предупреждение из свежего опыта.** В задаче FND-CORE-58 проверки ожидали отказ, который на деле приходил из соседнего модуля, и прогон зеленел при полностью удалённой проверке. Поэтому здесь каждая проверка обязана падать при порче **именно своего** места, и это проверяется руками.

Проверять:

1. Обе таблицы создаются; у обеих включена и принудительна изоляция строк, у обеих политика с обеими частями — `USING` и `WITH CHECK`.
2. Связи на `roles` и `users` — **составные, по паре `(tenant_id, …)`**, а не по одному `id`.
3. Частичные уникальные индексы на незакрытые записи присутствуют у обеих таблиц.
4. В `invites` хранится отпечаток, а не сам опознаватель: в тексте миграции нет колонки с именем вида `token` без `hash`.
5. Набор состояний в `CHECK` совпадает с тем, что объявлено в ядре.
6. Версия `202609170020` записывается в `up` и удаляется в `down`.

## Критерий приёмки

1. `npx eslint .` чист, прогон своего файла зелёный, пропущенных нет.
2. Утверждения безусловные: ни одного `expect` внутри `if` без броска для сужения типа.
3. Каждая из этих порч обязана ронять прогон:
   - у любой из двух таблиц убрана `FORCE ROW LEVEL SECURITY`;
   - в политике убрана часть `WITH CHECK`;
   - составная связь заменена на простую `REFERENCES roles(id)`;
   - частичный уникальный индекс на незакрытые приглашения убран;
   - `CHECK (from_user_id <> to_user_id)` убран;
   - из набора состояний выкинуто одно;
   - версия не записывается в `schema_migrations`.
4. **Проверять себя порчей до отправки.** В отчёт вносить только то, что видел красным своими глазами: испортить миграцию, прогнать, убедиться в красноте, вернуть через `git checkout -- apps/api/migrations/<файл>`.
5. В отчёте: число утверждений и по каждой порче — число упавших проверок; отдельно — совпал ли набор состояний с ядром.

## Оформление отчёта

В отчёте **не оформлять пути ссылками** — то есть не ставить круглые скобки с путём сразу после квадратных скобок с текстом. Проверка комплекта считает такую запись настоящей ссылкой и разрешает её относительно каталога файла — из `agents/pair3/done/` путь до `apps/api` не находится, и джоба документации краснеет. Пути писать в обратных кавычках. На этом уже покраснел PR #535.

## Если что-то в задаче окажется неверным

Задачу ставил я, и ошибался уже трижды (FND-CFG-28 — несуществующая связь пакетов, FND-CORE-57 — неназванные значения ошибок, FND-API-54 — если всплывёт). Если требование противоречит ядру или хранилищу — **не подгоняйте под него**, верните задачу с диагнозом в `rework`.
