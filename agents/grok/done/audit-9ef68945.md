# Post-merge audit — grok — 9ef68945

- **Аналитик:** grok
- **Диапазон:** `8c3d1045560b2d954dca80ffc693135f7c73119c..9ef68945cbfcde84bb2fa4928d5f5cb2b4d08e63`
- **Короткий SHA:** `9ef68945`
- **Merge tip:** 9ef68945 — Merge PR #709 FND-API-76 — одно имя набору прав, перевод базы сверяется с кодом (`acc-api76` → `main`)
- **Объём diff (apps/api):** migrations `202609190010_field_definitions_columns`, `202609190020_owner_permissions_and_roles`; src: `permissions.ts` (new), `db/bootstrap-plan.ts` (major), route/service rewires (`companies`/`contacts`/`dashboard`/`entity-*`/`field-definitions`/`history`/`invites`/`members`/`module-settings`/`modules`/`orders`/`server`/`session`/`isolation-test`/`index`); tests: `bootstrap-plan`/`bootstrap-run`/`owner-roles-migration`/`permission-set-coverage`/`select-columns-vs-migrations` (+1270/−110 code). Docs: `agents/pair3/done/FND-API-76-REVIEW-{REPORT,FINDING}.md` (~195 строк, вторично)
- **Дата:** 2026-09-19 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO` (migrations / permissions+bootstrap / routes / tests); чтение `permissions.ts`, `bootstrap-plan.ts`, `202609190020_*.sql`, `modules.ts#isTenantOwner`, `bootstrap-cli.ts` (caller ids); сверка prior bootstrap `BOOTSTRAP_ADMIN_PERMISSIONS` на `$FROM`; локальный probe `deterministicUlid`; статический scan `skip`/`it.fails`/`.only`/`permission('…')` вне `permissions.ts`. Vitest/SAST в этом тике не гонялись.

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата. Pair3 coder docs — учтены в объёме, не как источник находок.

## Находки

### 1. Средняя — миграция не приводит permissions существующих admin/member/guest к `role_defaults`

**Суть:** `202609190020` обновляет массив прав **только** у ролей с `name = 'owner'` (union-merge с `role_defaults`). Роли `admin`/`member`/`guest`, которые уже есть у арендатора, **не** получают `UPDATE` до списков из `DEFAULT_ROLE_PERMISSIONS` — им достаётся только INSERT «если роли ещё нет». Комментарий миграции прямо фиксирует: admin, не привязанный к создателю, остаётся `admin`. До FND-API-76 bootstrap создавал единственную роль `admin` с урезанным `BOOTSTRAP_ADMIN_PERMISSIONS` (contacts/context/orders/session:revoke — без invites/members/organization/records/settings). Типичный путь (создатель на единственном admin) → rename в owner + merge полного набора + INSERT свежего admin с defaults — ок. Но любой **уже существовавший** admin/member/guest, который не был переименован и не был «отсутствующим», навсегда остаётся со старым урезанным массивом, хотя код и тесты считают каноном `DEFAULT_ROLE_PERMISSIONS.*`.
**Место:** `apps/api/migrations/202609190020_owner_permissions_and_roles.up.sql` ~27 (комментарий), ~104–114 (`UPDATE` только `roles.name = 'owner'`), ~116–123 (INSERT missing only); контраст: `apps/api/src/permissions.ts` ~45–72 (`DEFAULT_ROLE_PERMISSIONS.admin` шире старого bootstrap).
**Сценарий отказа:** арендатор с двумя admin (или admin не у earliest user): после миграции «лишний» admin всё ещё без `invites:*` / `members:*` / `records:*` / `organization:read` / `settings:read` → 403 на маршрутах, которые новый канон admin обязан открывать; свежесозданный admin (INSERT) при этом полный — расхождение ролей с одним именем внутри тенанта.
**Уверенность:** подтверждено (SQL + prior bootstrap set на `$FROM`)
**Severity:** средняя

### 2. Средняя — orphan `owner`, если earliest user не связан с admin через `user_roles`

**Суть:** rename `admin`→`owner` срабатывает только если earliest user (`ORDER BY created_at, id`) привязан через `user_roles` к роли `admin` и у тенанта ещё нет `owner`. Иначе rename no-op; шаг 4 INSERT создаёт роль `owner` с полным `ALL_API_PERMISSIONS`, но **никого на неё не назначает**. Создатель остаётся на старом admin (урезанный набор из находки 1). `isTenantOwner` смотрит `context.roles === 'owner'|'role:owner'` — после такого прогона остаётся false, пока кто-то вручную не назначит owner.
**Место:** `apps/api/migrations/202609190020_owner_permissions_and_roles.up.sql` ~28–48 (rename через JOIN user_roles + earliest user), ~116–123 (INSERT owner без `user_roles`); `apps/api/src/modules.ts` ~92–99 (`isTenantOwner`).
**Сценарий отказа:** данные, где первый пользователь не на admin (ручная правка, смена состава ролей, earliest user без `user_roles`): миграция «успешна», появляется бесхозный owner; кабинетные owner-only операции (`requireTenantOwner`) продолжают отдавать NotFound; создатель без invites/members/records.
**Уверенность:** подозрение (путь в SQL подтверждён; частота на проде неизвестна — для штатного single-admin bootstrap путь закрыт)
**Severity:** средняя

### 3. Низкая — `buildBootstrapPlan` не отвергает совпадающие ULID ролей

**Суть:** `roleId` (owner), `adminRoleId` / `memberRoleId` / `guestRoleId` (или `roleIds.*` / `deterministicUlid`) валидируются порознь как ULID, но **нет** проверки pairwise distinct. Дубликат → `INSERT INTO roles` падает по PK / оставляет частичный план до транзакции run. CLI (`bootstrap-cli`) передаёт один `generateUlid()` для owner и опирается на deterministic для остальных — на счастливом пути ок; явный/тестовый caller с `adminRoleId === roleId` получает поздний DB error вместо `ValidationError`.
**Место:** `apps/api/src/db/bootstrap-plan.ts` ~206–274 (валидация ids), ~298–306 (четыре INSERT roles); тесты `bootstrap-plan.test.ts` ~451+ проверяют distinct только на happy path.
**Сценарий отказа:** deps с двумя одинаковыми role ULID → транзакция bootstrap откатывается / ошибка уникальности вместо раннего `ids/invalid_value`.
**Уверенность:** подтверждено (код; CLI сам по себе безопасен)
**Severity:** низкая

### 4. Низкая — down `202609190020` не откатывает данные ролей

**Суть:** down только `DELETE FROM schema_migrations WHERE version = '202609190020'`. Rename admin→owner, merge permissions owner и INSERT стандартных ролей остаются в БД. Повторный up частично идемпотентен (NOT EXISTS / merge), но «down» не восстанавливает прежнее состояние RBAC.
**Место:** `apps/api/migrations/202609190020_owner_permissions_and_roles.down.sql` ~1–5.
**Сценарий отказа:** оператор гоняет down/up ожидая отката прав — получает «чистую» schema_migrations при уже изменённых ролях; повторный up не чинит расхождения из находок 1–2.
**Уверенность:** подтверждено
**Severity:** низкая

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, `parseFloat` / `Number(...)` / `toFixed` на money-путях. `dashboard.ts` — только замена `permission(...)` на `PERMISSION_*`; `money` / `roundDiv` / `toTransport` не трогались.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Bootstrap SQL: имена таблиц/колонок зашиты; значения через `$n`; `permissions` всегда `ARRAY[$…]` (в т.ч. guest с одним правом — нужный фикс относительно scalar `$n` в TEXT[]).
- Миграция 020: UPDATE/INSERT в рамках `roles` с `UNIQUE (tenant_id, name)`; TEMP `role_defaults ON COMMIT DROP`; `generate_ulid()` локально в миграции. RLS-политик diff не меняет.
- Секретов/credentials в diff нет (`passwordHash` по-прежнему `$scrypt$` gate). XSS/HTML поверхностей нет (JSON API).
- Route permission checks: те же строковые права, единый источник `permissions.ts` — ослабления anyOf/allOf нет.

### Одно имя набору прав (FND-API-76 alias)

- `BOOTSTRAP_ADMIN_PERMISSIONS` убран из `bootstrap-plan.ts` / `index.ts` surface; owner берёт `DEFAULT_ROLE_PERMISSIONS.owner === ALL_API_PERMISSIONS` (same reference).
- Тесты: surface отдаёт набор ровно под одним именем; `permission-set-coverage` — спрос маршрутов ↔ `ALL_API_PERMISSIONS` в обе стороны; `owner-roles-migration` — SQL `role_defaults` ↔ код в обе стороны + сужение rename до creator.

### Поле `field_definitions` columns (010)

- `label` / `created_at` / `updated_at` ADD IF NOT EXISTS; down DROP IF EXISTS. `select-columns-vs-migrations` сверяет SELECT сервиса и `FIELD_DEFINITIONS_SYSTEM_COLUMNS` с миграциями — закрывает рассинхрон «код уже SELECT'ит то, чего не было в схеме».

### Локали / хост TZ

- Diff не добавляет UI-строк / `localeCompare` / зависимости от TZ хоста. Bootstrap `default_locale` — прежняя валидация.

### Регрессии permissions / roles / bootstrap

- Новые тенанты: роль создателя = `owner` + полный набор; admin/member/guest создаются с каноническими списками; `user_roles` вяжет создателя к owner — `isTenantOwner` начинает совпадать с именем роли (раньше bootstrap звал роль `admin` при проверке на `owner`).
- Штатный migrate path для single-admin-as-creator закрыт (rename + merge + INSERT). Пробелы — находки 1–2 на нетипичных данных.
- `getRolePermissions` неизвестной роли → `[]` (OrganizationRole ключи закрыты Record'ом).

### Вакуум тестов

- В изменённых тест-файлах нет `skip` / `it.fails` / `xit` / `.only` / `todo` / `describe.skip`.
- `select-columns-vs-migrations.test.ts` ~155: `.catch(() => undefined)` на `get` — намеренно глотает NotFound после записи SELECT в recorder; length≥2 и undeclared-columns всё ещё жёсткие — не вакуум маскировки продуктового дефекта.
- Покрытие усилено (migration↔code, demand scan, bootstrap четыре роли, ARRAY даже для одного permission). Локальный vitest не гонялся.

### Docs в диапазоне (вторично)

- `agents/pair3/done/FND-API-76-REVIEW-REPORT.md` / `FND-API-76-REVIEW-FINDING.md` — отчёты исполнителя/приёмки (~195 строк); находки аудита только по коду/SQL.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-9ef68945` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-9ef68945.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | (1) Миграция follow-up: для существующих `admin`/`member`/`guest` сделать merge/replace permissions из `role_defaults` (или хотя бы union), не только INSERT missing. (2) Если после шагов 1–3 у тенанта есть `owner` без `user_roles` на earliest user — назначить или залогировать. (3) В `buildBootstrapPlan` — `ValidationError`, если owner/admin/member/guest ids не pairwise distinct. (4) По желанию: down 020 документировать как irreversible data migration. |
| Prior | audit-8c3d1045 (ADM-9) — вне этого диапазона; FND-API-76 — новый RBAC/permissions surface |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 1            | 1          |
| низкая     | 2            | 0          |
| info       | 0            | 0          |

Код приложения не менялся. PR не открывался.
