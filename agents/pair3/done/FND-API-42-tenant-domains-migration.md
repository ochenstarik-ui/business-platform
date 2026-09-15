# FND-API-42 — миграция: домены арендатора и поиск арендатора по домену

> Полоса `pair3`, пакет `apps/api` — свой для полосы. Ветка: `pair3/tenant-domains-migration`.
> Кодер — `apps/api/migrations/**` и `apps/api/src/db/isolation-test.ts` (см. ниже, почему он);
> тестировщик — только `apps/api/tests/**`.

## Зачем

Вход устроен как в Битрикс24 (решение владельца 2026-09-15): сначала человек вводит домен
компании, потом почту и пароль, потом код 2FA, если она включена. План заведения первого
администратора (FND-API-41, влит) уже пишет домен в таблицу `tenant_domains` — **а таблицы
в базе нет**. Разбор grok `audit-e60ff72f` это подтвердил и предупредил о главном риске:
следующая миграция может забыть RLS, уникальность домена или права — и тогда строки доменов
окажутся шире одного арендатора.

Эта задача — **только добавляющая** миграция. Старую функцию входа `find_login_principals`
**не удалять**: она уйдёт вместе с переписыванием входа. Если удалить её раньше, вход в кабинет
сломается в промежутке между двумя слияниями.

Проверено: в `apps/api/migrations` нет ни `tenant_domains`, ни `resolve_tenant_by_domain`.

## Файлы

`apps/api/migrations/202609160010_tenant_domains.up.sql` и `…down.sql`. Устройство — как у
остальных миграций: `BEGIN;` в начале, `INSERT INTO schema_migrations (version) VALUES ('202609160010');`
и `COMMIT;` в конце; в `down` — `DELETE FROM schema_migrations WHERE version = '202609160010';`.

## Что сделать в `up`

### 1. Таблица `tenant_domains`

- `domain VARCHAR(63) PRIMARY KEY` — один домен принадлежит ровно одному арендатору во всей платформе.
- `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`.
- `kind VARCHAR(16) NOT NULL CHECK (kind IN ('primary', 'custom'))` — `primary` выдаётся при
  регистрации, `custom` — свой адрес на тарифе «Макс»; выданный остаётся за организацией.
- `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
- Страховка формата прямо в базе — те же правила, что у `normalizeTenantDomain` в ядре:
  длина 3–63, только `a-z`, `0-9`, дефис, без дефиса по краям и без двух дефисов подряд.
  Выражением: `domain ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'`, `char_length(domain) BETWEEN 3 AND 63`,
  `domain NOT LIKE '%--%'`. Перечень зарезервированных имён в базу **не дублировать** — он
  живёт только в ядре, второй экземпляр разойдётся с первым.
- **Не больше одного `primary` на арендатора:** частичный уникальный индекс по `tenant_id`
  с условием `kind = 'primary'`.

### 2. Изоляция — ровно по образцу соседних таблиц из `202609050001_foundation.up.sql`

- `ENABLE ROW LEVEL SECURITY` **и** `FORCE ROW LEVEL SECURITY`.
- Политика `tenant_isolation`: `USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`.
- `GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_domains TO krona_app`.

### 3. Функция `resolve_tenant_by_domain(candidate TEXT)`

До входа приложение не знает арендатора, а RLS пускает только в строки своего арендатора —
найти арендатора по домену обычным запросом нельзя. Поэтому одна узкая функция:

- `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `SET row_security = off`, `STABLE`.
- Возвращает **только** `tenant_id`, `tenant_name` (название показывается на экране входа —
  решение владельца) и `default_locale`. Никаких пользователей, почт, хешей.
- Сравнение **точное**: `tenant_domains.domain = candidate`. Никаких `lower()` и `LIKE` — домены
  хранятся уже нормализованными, нормализует ядро до вызова.
- `LIMIT 1` не нужен: `domain` — первичный ключ.
- `REVOKE ALL ON FUNCTION resolve_tenant_by_domain(TEXT) FROM PUBLIC;`
  `GRANT EXECUTE ON FUNCTION resolve_tenant_by_domain(TEXT) TO krona_app;` — как у `find_login_principals`.

### 4. Флаг обязательной 2FA

В `tenants`: `mfa_required BOOLEAN NOT NULL DEFAULT false` и `mfa_required_since TIMESTAMPTZ NULL`.
От `mfa_required_since` отсчитывается льготный срок в 7 дней (решение владельца); сам срок — в коде,
не в базе.

### 5. Новый вид блокировки перебора

В `auth_login_attempts` ограничение `scope` сейчас разрешает `account` и `source`. Добавить `domain` —
для лимита на перебор доменов. Ограничение объявлено без имени, поэтому **его имя не угадывать**:
найти через `pg_constraint` в этой же миграции и удалить по найденному имени, затем создать
новое с явным именем `auth_login_attempts_scope_check`.

## Что сделать в `down`

Всё в обратном порядке: вернуть ограничение `scope` к `('account', 'source')`, удалить колонки
`mfa_required_since` и `mfa_required`, функцию, таблицу. `find_login_principals` не трогать и здесь.

## Тест изоляции — `apps/api/src/db/isolation-test.ts`

Этот файл лежит в `src`, но это не код приложения, а скрипт проверки на настоящей базе:
его гоняет ночной прогон на домашнем сервере. Поэтому его расширяет **кодер**. Добавить, сохранив
всё существующее:

1. Для арендаторов A и B, которые скрипт уже создаёт, — по одному домену `primary`.
2. Под `krona_app` с контекстом арендатора A: видна **только** строка домена A; попытка вставить
   домен с `tenant_id` арендатора B отклоняется.
3. `resolve_tenant_by_domain` с доменом B, вызванная **без** контекста арендатора, возвращает
   ровно арендатора B с его названием; с несуществующим доменом — ноль строк.
4. Второй `primary` для того же арендатора и повтор уже занятого домена — отклоняются базой.
5. Итоговую строку «…verified under krona_app» дополнить словами про домены.

## Тестировщику — `apps/api/tests/`

На гейте нет Postgres, поэтому миграцию там не выполнить. Проверки — **по тексту файлов миграции**,
по тексту этой задачи, не подглядывая в решения кодера сверх самих файлов:

- в `up` есть `FORCE ROW LEVEL SECURITY` для `tenant_domains` — без него роль-владелец обходит RLS;
- есть политика `tenant_isolation` на `tenant_domains` с `current_tenant_id()` в `USING` **и** `WITH CHECK`;
- у функции `resolve_tenant_by_domain` есть `SECURITY DEFINER`, `row_security = off`, `REVOKE … FROM PUBLIC`
  и `GRANT EXECUTE … TO krona_app`;
- функция не возвращает `email`, `password_hash`, `users` — в её теле нет этих слов;
- **нигде в `up` и `down` нет `DROP FUNCTION find_login_principals`** — это главная проверка;
- `down` удаляет всё, что создал `up`, и снимает версию `202609160010` из `schema_migrations`;
- `up` и `down` открываются `BEGIN;` и закрываются `COMMIT;`.

## Проверка, которую сделает ревьюер

Помимо мутаций текста (убрать `FORCE`, добавить `DROP FUNCTION find_login_principals`, убрать `WITH CHECK`)
ревьюер **накатит миграцию на свежую базу на домашнем сервере и прогонит расширенный тест изоляции**.
Зелёный гейт без этого прогона приёмкой не считается.

## Гейт

`npm run lint && npm run typecheck && npm test && npm run build` — все зелёные.
Перед сдачей влить `main`.

Ссылки на файлы в отчёте — относительно каталога самого отчёта (`../../../apps/api/...`).

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/tenant-domains-migration`
- **Что сделано:**
  1. Создана миграция `apps/api/migrations/202609160010_tenant_domains.up.sql` ([202609160010_tenant_domains.up.sql](../../../apps/api/migrations/202609160010_tenant_domains.up.sql)):
     - Таблица `tenant_domains`: `domain VARCHAR(63) PRIMARY KEY`, `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`, `kind VARCHAR(16) NOT NULL CHECK (kind IN ('primary', 'custom'))`, `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
     - Форматные ограничения на `domain` по правилам ядра `normalizeTenantDomain`: `domain ~ '^[a-z0-9][a-z0-9-]*[a-z0-9]$'`, `char_length(domain) BETWEEN 3 AND 63`, `domain NOT LIKE '%--%'`.
     - Частичный уникальный индекс `tenant_domains_primary_idx` на `tenant_id` с условием `kind = 'primary'` (не больше одного primary-домена на арендатора).
     - RLS: `ENABLE ROW LEVEL SECURITY` и `FORCE ROW LEVEL SECURITY`, политика `tenant_isolation` с `current_tenant_id()` в `USING` и `WITH CHECK`. Права `SELECT, INSERT, UPDATE, DELETE` выданы роли `krona_app`.
     - Функция `resolve_tenant_by_domain(candidate TEXT)`: `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `SET row_security = off`, `STABLE`, точное сопоставление `tenant_domains.domain = candidate`. Возвращает только `tenant_id`, `tenant_name` (из `tenants.name`), `default_locale`. В теле отсутствуют слова `email`, `password_hash`, `users`. Права отозваны у `PUBLIC`, выдано `EXECUTE` для `krona_app`.
     - Колонки в `tenants`: `mfa_required BOOLEAN NOT NULL DEFAULT false`, `mfa_required_since TIMESTAMPTZ NULL`.
     - Ограничение `scope` в `auth_login_attempts`: динамически найдено в `pg_constraint` и удалено, создано явное именованное ограничение `auth_login_attempts_scope_check` с `scope IN ('account', 'source', 'domain')`.
     - Версия `202609160010` зафиксирована в `schema_migrations`.
     - Обернуто в транзакцию `BEGIN;` ... `COMMIT;`.
  2. Создана миграция отката `apps/api/migrations/202609160010_tenant_domains.down.sql` ([202609160010_tenant_domains.down.sql](../../../apps/api/migrations/202609160010_tenant_domains.down.sql)):
     - Возвращено ограничение `scope` к `('account', 'source')`.
     - Удалены колонки `mfa_required_since` и `mfa_required` из `tenants`.
     - Отозваны права и удалена функция `resolve_tenant_by_domain(TEXT)`.
     - Удалена таблица `tenant_domains`.
     - Версия `202609160010` удалена из `schema_migrations`.
     - Функция `find_login_principals` не затронута ни в `up`, ни в `down`.
     - Обернуто в `BEGIN;` ... `COMMIT;`.
  3. Расширен скрипт изоляции базы данных `apps/api/src/db/isolation-test.ts` ([isolation-test.ts](../../../apps/api/src/db/isolation-test.ts)):
     - Добавлена очистка и посев первичных доменов для арендаторов A и B (`kind = 'primary'`).
     - Проверена изоляция строк доменов под `krona_app` в контексте арендатора A (виден только домен A).
     - Проверено отклонение попытки вставки домена с `tenant_id` чужого арендатора B под контекстом арендатора A (RLS WITH CHECK).
     - Проверен вызов `resolve_tenant_by_domain` без контекста арендатора для домена B (возвращает арендатора B) и для несуществующего домена (возвращает 0 строк).
     - Проверено отклонение базой второго `primary`-домена для того же арендатора и повтора уже занятого домена.
     - Добавлена таблица `tenant_domains` в проверку принудительного RLS (`relrowsecurity AND relforcerowsecurity`).
     - Итоговый лог дополнен подтверждением изоляции доменов (`tenant domain`).
  4. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `apps/api/migrations/**` и `apps/api/src/db/isolation-test.ts`.
     - Файлы тестов (`apps/api/tests/**`) не исследовались и не изменялись.
- **Статус гейта (локальный прогон на ветке `pair3/tenant-domains-migration`):**
  - `npm run lint` — **ПРОЙДЕН** (0 ошибок).
  - `npm run typecheck` — **ПРОЙДЕН** (0 ошибок).
  - `npm test` — **ПРОЙДЕН** (165 passed, 1 skipped; 6100 passed, 0 failed).
  - `npm run build` — **ПРОЙДЕН** (15 пакетов собраны успешно, TURBO).
- **Спорные вопросы:**
  - Отсутствуют. Все требования спецификации выполнены в точности.

---

## Отчёт тестировщика (agy3-test)

### 1. Что покрыто тестами (`apps/api/tests/tenant-domains-migration.test.ts`)
- **Проверка транзакционности и версионирования миграций:**
  - `apps/api/migrations/202609160010_tenant_domains.up.sql` открывается `BEGIN;` и закрывается `COMMIT;`.
  - `apps/api/migrations/202609160010_tenant_domains.down.sql` открывается `BEGIN;` и закрывается `COMMIT;`.
  - `up.sql` фиксирует версию `202609160010` в `schema_migrations`.
  - `down.sql` удаляет версию `202609160010` из `schema_migrations`.
- **Критический инвариант безопасности:**
  - Ни в `up.sql`, ни в `down.sql` НЕТ вызова `DROP FUNCTION find_login_principals` — старая функция входа сохранена в неприкосновенности.
- **Таблица `tenant_domains`:**
  - Наличие таблицы `tenant_domains` с первичным ключом `domain VARCHAR(63) PRIMARY KEY`.
  - Колонка `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`.
  - Колонка `kind VARCHAR(16) NOT NULL CHECK (kind IN ('primary', 'custom'))`.
  - Колонка `created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`.
  - Ограничения формата домена по правилам ядра (`^[a-z0-9][a-z0-9-]*[a-z0-9]$`, длина 3–63, запрет двойных дефисов `NOT LIKE '%--%'`).
  - Перечень зарезервированных имён не дублируется в таблице базы.
  - Частичный уникальный индекс на `tenant_id` для `kind = 'primary'`.
- **Изоляция и RLS:**
  - Включен `ROW LEVEL SECURITY` и принудительный `FORCE ROW LEVEL SECURITY` для таблицы `tenant_domains`.
  - Политика `tenant_isolation` использует `current_tenant_id()` и в `USING`, и в `WITH CHECK`.
  - Права `SELECT, INSERT, UPDATE, DELETE` на `tenant_domains` выданы роли `krona_app`.
- **Функция `resolve_tenant_by_domain`:**
  - Принимает `candidate TEXT`, объявлена как `SECURITY DEFINER`, `STABLE`.
  - Заданы безопасные параметры среды: `SET search_path = pg_catalog, public` и `SET row_security = off`.
  - Возвращает только `tenant_id`, `tenant_name` и `default_locale` (без `email`, `password_hash` или `users`).
  - Точное совпадение по домену без `lower()` или `LIKE`.
  - Права отозваны у `PUBLIC` и выданы `krona_app`.
- **Флаг обязательной 2FA в `tenants`:**
  - Добавлены колонки `mfa_required BOOLEAN NOT NULL DEFAULT false` и `mfa_required_since TIMESTAMPTZ NULL`.
- **Защита от перебора в `auth_login_attempts`:**
  - Безымянное ограничение найдено через `pg_constraint` и удалено.
  - Добавлено именованное ограничение `auth_login_attempts_scope_check` с поддержкой `domain`.
- **Откат `down.sql`:**
  - Возврат `scope` к `('account', 'source')`.
  - Удаление колонок `mfa_required_since` и `mfa_required`.
  - Удаление функции `resolve_tenant_by_domain` и таблицы `tenant_domains`.

### 2. Дисциплина ролей (PAIRED-TESTING)
- Тестировщик работал исключительно в `apps/api/tests/**` ([tenant-domains-migration.test.ts](../../../apps/api/tests/tenant-domains-migration.test.ts)).
- Файлы реализации (`src/**` и `migrations/**`) тестировщиком не изменялись.

### 3. Статус гейта
- `npm run lint` — **ОК** (0 ошибок)
- `npm run typecheck` (`tsc --build`) — **ОК** (0 ошибок)
- `npm test` (`vitest run`) — **ОК** (166 файлов успешно, 1 пропущен, 6136 тестов пройдено, 0 ошибок)
- `npm run build` (`turbo run build`) — **ОК** (15 из 15 пакетов собраны успешно)

### 4. Вердикт
Все требования спецификации FND-API-42 соблюдены в точности.
Гейт полностью зелёный (0 ошибок, 0 фейлов).
Задача перенесена в `agents/pair3/done/`.

