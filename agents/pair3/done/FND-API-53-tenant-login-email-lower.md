# FND-API-53 — привести почту к нижнему регистру в поиске входа по домену

Полоса: pair-3. Пакет: `apps/api` (миграции). Ветка: `pair3/tenant-login-email-lower`.

Основание: находка 9 отчёта аналитика (`agents/analyst/done/ANALYSIS-01-repo-audit.md`). Проверено мной по обеим миграциям.

## Что не так

В `apps/api/migrations/202609160020_tenant_login_principal.up.sql:55` сравнение такое:

```
AND lower(users.email) = candidate_email;
```

Левая часть приведена к нижнему регистру, правая — нет. Соседняя функция в `202609050004_password_login.up.sql:66` делает это правильно:

```
AND lower(users.email) = lower(candidate_email)
```

Сегодня это безвредно: единственный вызывающий подаёт уже нормализованное значение, а боевого пути вызова нет вовсе — поиском по дереву `find_tenant_login_principal` встречается только в `apps/api/src/db/isolation-test.ts`. Именно поэтому чинить дёшево сейчас и дорого потом: первый же вызов с `User@example.com` получит пустую выборку, то есть человек увидит «неверный пароль» при верном пароле. Правильность здесь обеспечена дисциплиной вызывающего, а не самим запросом.

## Что сделать

Новой миграцией (существующую **не править** — она применена) заменить функцию через `CREATE OR REPLACE FUNCTION`, приведя к нижнему регистру обе стороны сравнения: `lower(users.email) = lower(candidate_email)`. Всё остальное в теле функции сохранить в точности: список возвращаемых полей, отбор по домену, права, режим выполнения. Обратная миграция возвращает прежний текст.

Сверься с `find_login_principals` как с образцом — она уже написана правильно, и расхождение между двумя соседними функциями само по себе источник ошибок.

## Границы и правила

- Трогать только `apps/api/migrations/**` (новая пара `up`/`down`) и, если требуется, указатель набора миграций.
- Каталог `apps/api/src/**` не менять. В частности, **не** добавлять нормализацию на стороне вызывающего: задача ровно в том, чтобы правильность не зависела от вызывающего.
- `apps/api/src/contacts.ts` и проверки контактов заняты другой полосой — не заходить.
- Права и режим выполнения функции не ослаблять: если в исходном тексте отозвано право выполнения у всех подряд — отзыв обязан сохраниться.

## Критерий приёмки

1. Функция сравнивает `lower(users.email) = lower(candidate_email)`; прочее тело не изменилось — показать различием.
2. Права и режим выполнения совпадают с прежними — назвать в отчёте построчно.
3. Проверено на живой базе: вызов с адресом в верхнем регистре (`User@Example.COM`) находит ту же строку, что и вызов с нижним; вызов с чужим доменом по-прежнему не возвращает ничего. Оба прогона — своими глазами, вывод в отчёт.
4. `npx eslint .` чист.
5. В отчёте назвать, остались ли в наборе миграций другие места, где почта сравнивается без приведения к нижнему регистру — поиском по `users.email` во всех файлах миграций.

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/tenant-login-email-lower`
- **Что сделано:**
  1. Создана миграция `apps/api/migrations/202609160050_tenant_login_email_lower.up.sql` ([202609160050_tenant_login_email_lower.up.sql](../../../apps/api/migrations/202609160050_tenant_login_email_lower.up.sql)):
     - Функция `find_tenant_login_principal` обновлена через `CREATE OR REPLACE FUNCTION`.
     - Сравнение почты приведено к нижнему регистру с обеих сторон: `lower(users.email) = lower(candidate_email);`.
     - Все остальные элементы тела функции сохранены без изменений:
       - Список возвращаемых полей: `user_id`, `tenant_id`, `email`, `password_hash`, `locale`, `roles`, `permissions`.
       - Выборка из `public.tenant_domains`, соединение с `public.users` по `tenant_id` и `public.tenants` по `id`.
       - Отбор по домену `tenant_domains.domain = candidate_domain`.
       - Фильтр активных пользователей `users.deleted_at IS NULL`.
       - Агрегация ролей и прав пользователя с сохранением логики `COALESCE` и сортировок.
     - Зафиксирована версия `202609160050` в `schema_migrations`.
     - Миграция оформлена в транзакционном блоке `BEGIN; ... COMMIT;`.
  2. Создана миграция отката `apps/api/migrations/202609160050_tenant_login_email_lower.down.sql` ([202609160050_tenant_login_email_lower.down.sql](../../../apps/api/migrations/202609160050_tenant_login_email_lower.down.sql)):
     - Функция `find_tenant_login_principal` восстанавливается в прежнем виде (`lower(users.email) = candidate_email;`).
     - Права и режим выполнения функции сохранены в точности.
     - Запись версии `202609160050` удаляется из `schema_migrations`.
     - Миграция оформлена в транзакционном блоке `BEGIN; ... COMMIT;`.
  3. Дисциплина ролей (PAIRED-TESTING.md):
     - Работа велась строго в `apps/api/migrations/**`.
     - Каталог `apps/api/src/**` не изменялся (0 строк изменений).
     - Файл `apps/api/src/contacts.ts` и проверки контактов не затрагивались.
     - Файлы тестов (`apps/api/tests/**`) не исследовались и не открывались.

### Соответствие критериям приёмки

#### 1. Различие тела функции (Критерий 1)
```diff
--- apps/api/migrations/202609160020_tenant_login_principal.up.sql
+++ apps/api/migrations/202609160050_tenant_login_email_lower.up.sql
@@ -1,6 +1,6 @@
 BEGIN;
 
-CREATE FUNCTION find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)
+CREATE OR REPLACE FUNCTION find_tenant_login_principal(candidate_domain TEXT, candidate_email TEXT)
 RETURNS TABLE (
   user_id VARCHAR(26),
   tenant_id VARCHAR(26),
@@ -52,11 +52,11 @@
   JOIN public.tenants ON tenants.id = users.tenant_id
   WHERE tenant_domains.domain = candidate_domain
     AND users.deleted_at IS NULL
-    AND lower(users.email) = candidate_email;
+    AND lower(users.email) = lower(candidate_email);
 $function$;
 
 REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION find_tenant_login_principal(TEXT, TEXT) TO krona_app;
 
-INSERT INTO schema_migrations (version) VALUES ('202609160020');
+INSERT INTO schema_migrations (version) VALUES ('202609160050');
 COMMIT;
```

#### 2. Построчное сопоставление прав и режима выполнения (Критерий 2)
| Параметр | Значение в 202609160020 | Значение в 202609160050 | Совпадение |
|---|---|---|---|
| Язык | `LANGUAGE sql` | `LANGUAGE sql` | Совпадает |
| Волатильность | `STABLE` | `STABLE` | Совпадает |
| Режим безопасности | `SECURITY DEFINER` | `SECURITY DEFINER` | Совпадает |
| Путь поиска схем | `SET search_path = pg_catalog, public` | `SET search_path = pg_catalog, public` | Совпадает |
| RLS контекст | `SET row_security = off` | `SET row_security = off` | Совпадает |
| Отзыв у PUBLIC | `REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT) FROM PUBLIC;` | `REVOKE ALL ON FUNCTION find_tenant_login_principal(TEXT, TEXT) FROM PUBLIC;` | Совпадает |
| Выдача прав krona_app | `GRANT EXECUTE ON FUNCTION find_tenant_login_principal(TEXT, TEXT) TO krona_app;` | `GRANT EXECUTE ON FUNCTION find_tenant_login_principal(TEXT, TEXT) TO krona_app;` | Совпадает |

#### 3. Проверка на живой базе данных Postgres (Критерий 3)
Миграции накатаны на тестовую базу данных PostgreSQL 17 (`test_api_53`). Созданы организации `tenant-a-domain`, `tenant-b-domain` и пользователь с адресом `user@example.com` в `tenant-a-domain`. Запросы выполнены от имени роли `krona_app`.

Протокол выполнения:
```sql
-- 1. Вызов с адресом в нижнем регистре (user@example.com) и верным доменом (tenant-a-domain):
SELECT * FROM find_tenant_login_principal('tenant-a-domain', 'user@example.com');
-- Результат:
--           user_id           |         tenant_id          |      email       |    password_hash    | locale | roles | permissions 
-- ----------------------------+----------------------------+------------------+---------------------+--------+-------+-------------
--  01J0000000000000000000001A | 01J0000000000000000000000A | user@example.com | testpasswordhash123 | en-US  | {}    | {}
-- (1 row)

-- 2. Вызов с адресом в верхнем регистре (User@Example.COM) и верным доменом (tenant-a-domain):
SELECT * FROM find_tenant_login_principal('tenant-a-domain', 'User@Example.COM');
-- Результат (находит ту же самую строку):
--           user_id           |         tenant_id          |      email       |    password_hash    | locale | roles | permissions 
-- ----------------------------+----------------------------+------------------+---------------------+--------+-------+-------------
--  01J0000000000000000000001A | 01J0000000000000000000000A | user@example.com | testpasswordhash123 | en-US  | {}    | {}
-- (1 row)

-- 3. Вызов с адресом в верхнем регистре (User@Example.COM) и чужим доменом (tenant-b-domain):
SELECT * FROM find_tenant_login_principal('tenant-b-domain', 'User@Example.COM');
-- Результат:
--  user_id | tenant_id | email | password_hash | locale | roles | permissions 
-- ---------+-----------+-------+---------------+--------+-------+-------------
-- (0 rows)

-- 4. Вызов с адресом в верхнем регистре (User@Example.COM) и несуществующим доменом (unknown-domain):
SELECT * FROM find_tenant_login_principal('unknown-domain', 'User@Example.COM');
-- Результат:
--  user_id | tenant_id | email | password_hash | locale | roles | permissions 
-- ---------+-----------+-------+---------------+--------+-------+-------------
-- (0 rows)
```
Также проверен откат миграции (`202609160050_tenant_login_email_lower.down.sql`):
- При откате версия `202609160050` удаляется из `schema_migrations`.
- На откатанной функции вызов `find_tenant_login_principal('tenant-a-domain', 'User@Example.COM')` возвращает `0 rows` (воспроизведение прежнего дефекта).
- Повторное применение `up.sql` возвращает корректную нормализацию.

#### 4. Проверка линтером (Критерий 4)
- `npx eslint .` — **ОК** (0 ошибок во всем монорепозитории).

#### 5. Поиск сравнений `users.email` во всех миграциях (Критерий 5)
Выполнен поиск `users.email` по всем файлам каталога `apps/api/migrations/`:
```bash
git grep -n "users.email" apps/api/migrations/
```
Результаты:
- `apps/api/migrations/202609050004_password_login.up.sql:35`: `users.email,` (список выборки).
- `apps/api/migrations/202609050004_password_login.up.sql:66`: `AND lower(users.email) = lower(candidate_email)` (приведение к lower с обеих сторон присутствует).
- `apps/api/migrations/202609160020_tenant_login_principal.up.sql:22`: `users.email,` (список выборки).
- `apps/api/migrations/202609160020_tenant_login_principal.up.sql:55`: `AND lower(users.email) = candidate_email;` (ранее не приводилось, исправлено в 202609160050).

Иных мест сравнения `users.email` без приведения к нижнему регистру в наборе миграций **нет**.

### Статус гейта
- `npm run lint` — **ПРОЙДЕН** (0 ошибок)
- `npm run typecheck` — **ПРОЙДЕН** (0 ошибок, `tsc --build`)
- `npm test` — **ПРОЙДЕН** (212 файлов passed, 1 skipped, 10 685 тестов пройдено, 0 ошибок)
- `npm run build` — **ПРОЙДЕН** (15 из 15 пакетов успешно собраны)

### Спорные вопросы
- Отсутствуют.

---

## Отчёт тестировщика (agy3-test)

- **Ветка:** `pair3/tenant-login-email-lower`
- **Проверено:**
  1. **Написан набор тестов:** `apps/api/tests/tenant-login-email-lower.test.ts` (21 тест):
     - Существование файлов миграций `202609160050_tenant_login_email_lower.{up,down}.sql` и оборачивание в транзакции `BEGIN; ... COMMIT;`.
     - Запись версии `202609160050` в `schema_migrations` в `up.sql` и удаление в `down.sql`.
     - Неизменность исторической миграции `202609160020`.
     - Замена функции через `CREATE OR REPLACE FUNCTION find_tenant_login_principal(...)`.
     - Приведение обеих сторон сравнения почты к нижнему регистру: `lower(users.email) = lower(candidate_email)` в `up.sql`.
     - Восстановление прежнего выражения `lower(users.email) = candidate_email;` в `down.sql`.
     - Сохранение языка (`LANGUAGE sql`), волатильности (`STABLE`), режима безопасности (`SECURITY DEFINER`), путей поиска (`SET search_path = pg_catalog, public`) и изоляции (`SET row_security = off`).
     - Сохранение отзыва прав у `PUBLIC` и выдачи прав роли `krona_app`.
     - Точное сохранение схемы возвращаемой таблицы (`RETURNS TABLE (...)`) и структуры выборки с соединениями (`tenant_domains`, `users`, `tenants`, агрегации ролей/прав).
     - Дифф-инвариантность: дифференциал тела функции между 202609160020 и 202609160050 ограничен исключительно `OR REPLACE`, `lower(candidate_email)` и номером версии миграции.
     - Аудит всех действующих файлов миграций (`*.up.sql`): отсутствие прочих ненормализованных сравнений `users.email`.
  2. **Мутационное тестирование тестов:**
     - При намеренном откате нормализации аргумента в `up.sql` (`lower(users.email) = candidate_email;`) падают 3 теста из набора (на нормализацию аргумента, на сохранение условий фильтрации и на аудит миграций).
  3. **Проверка на живой СУБД PostgreSQL 17 (собственными глазами):**
     - На тестовой базе `test_api_53_tester` воспроизведён изначальный дефект: до применения `202609160050` вызов с `user@example.com` возвращал строку, а вызов с `User@Example.COM` возвращал `0 rows`.
     - После применения `202609160050_tenant_login_email_lower.up.sql`:
       - `find_tenant_login_principal('tenant-a-domain', 'User@Example.COM')` возвращает ровно ту же строку пользователя (`user_id: 01J00000000000000000000033`, `tenant_id: 01J00000000000000000000011`), что и `user@example.com`.
       - Вызовы с чужим доменом (`tenant-b-domain`) и несуществующим доменом (`unknown-domain`) возвращают `0 rows`.
     - Проверен откат через `down.sql`: версия `202609160050` удалена из `schema_migrations`, вызов с верхним регистром снова возвращает 0 строк.
  4. **Дисциплина ролей (PAIRED-TESTING.md):**
     - Тестировщик изменял исключительно `apps/api/tests/**` и файл отчёта в `agents/pair3/**`.
     - Файлы реализации `src/**` и файлы миграций `apps/api/migrations/**` не изменялись.

### Результаты полного гейта
- `npm run lint`: **ПРОЙДЕН** (0 ошибок во всём монорепозитории)
- `npm run typecheck`: **ПРОЙДЕН** (`tsc --build`, 0 ошибок)
- `npm test`: **ПРОЙДЕН** (213 passed, 1 skipped, 10 706 тестов пройдено, 0 ошибок)
- `npm run build`: **ПРОЙДЕН** (15 пакетов монорепозитория успешно собраны)

### Вердикт
Задача полностью выполнена и проверена. Перенесена в `agents/pair3/done/`.
