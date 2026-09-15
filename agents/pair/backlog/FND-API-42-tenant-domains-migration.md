# FND-API-42 — миграция: домены арендатора и поиск арендатора по домену

> **В очереди.** Выдаётся полосе pair-1 после приёмки FND-CORE-27;
> при переносе в `agents/pair/coder-inbox/` эту шапку снять.
>
> Полоса `pair` (это pair-1; каталог `agents/pair/`, без цифры).
> Пакет `apps/api` — чужой для полосы, но pair-3 стоит до сброса лимита подписки.
> Ветка: `pair/tenant-domains-migration`.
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
