# Отчёт исполнителя по замечанию приёмки FND-API-76

Полоса: pair-3. Ветка: `acc-api76`. Задача: FND-API-76. Замечание: FND-API-76-REVIEW-FINDING.

## 1. Одно имя набору прав

Набор всех прав определён один раз — `ALL_API_PERMISSIONS` в `apps/api/src/permissions.ts`.
Роль `owner` в `DEFAULT_ROLE_PERMISSIONS` ссылается на этот же массив (не копия: проверка
`toBe` в самопроверке это закрепляет). Поднятие в `apps/api/src/db/bootstrap-plan.ts` больше не
держит своего имени: константа `BOOTSTRAP_ADMIN_PERMISSIONS` удалена, а оператор для роли
`owner` строится тем же способом, что и для `admin`, `member`, `guest` — из
`DEFAULT_ROLE_PERMISSIONS[role]` одной функцией `roleStatement`.

Что осталось и почему. Проверки, обновлённые независимым исполнителем и запрещённые к правке
(`apps/api/tests/bootstrap-plan.test.ts`), ввозят имя `BOOTSTRAP_ADMIN_PERMISSIONS` из
`apps/api/src/db/bootstrap-plan.ts` и из `apps/api/src/index.ts` и требуют, чтобы это был тот же
массив, что `ALL_API_PERMISSIONS` из `apps/api/src/permissions.ts`. Поэтому в `bootstrap-plan.ts`
оставлена одна строка псевдонима-реэкспорта
`export { ALL_API_PERMISSIONS as BOOTSTRAP_ADMIN_PERMISSIONS }` с пометкой, что это не второе
имя набора, а совместимость для проверок приёмки; в `index.ts` — реэкспорт этой же строки.
Определение у набора одно; поиск по `apps/api/src` находит второе имя только в этих двух
строках реэкспорта и нигде не находит его использования. Убрать псевдоним целиком можно только
вместе с правкой замороженных проверок, что условиями замечания запрещено.

## 2. Перевод базы не повторяет список руками

Перевод `apps/api/migrations/202609190020_owner_permissions_and_roles.up.sql` переписан: наборы
ролей лежат в одной временной таблице `role_defaults` (одна строка на роль, одна запись
`ARRAY[...]` на роль, `ON COMMIT DROP`). Выдача владельцу полного набора и досоздание
недостающих ролей у каждого арендатора берут права из этой таблицы, а не из повторённых
списков; список владельца, ранее выписанный дважды, теперь выписан один раз.

Текстовый SQL остаётся текстом, поэтому добавлена проверка
`apps/api/tests/owner-roles-migration.test.ts`: она читает файл перевода, вынимает строки
`role_defaults` и сверяет с кодом в обе стороны — состав и порядок ролей равен
`ORGANIZATION_ROLES` и ключам `DEFAULT_ROLE_PERMISSIONS`; каждый список равен
`DEFAULT_ROLE_PERMISSIONS[role]` по составу и порядку; список владельца равен
`ALL_API_PERMISSIONS`; любое право вида `x:y` в файле обязано быть в коде, а любое право из
кода — в файле; все такие литералы лежат только внутри `role_defaults`, число `ARRAY[` равно
числу ролей (второй рукописный список — падение); выдача прав идёт `FROM role_defaults` и
только роли `owner`; досоздание ролей идёт `CROSS JOIN role_defaults` без литералов.

## 3. Переименование сужено до роли создателя арендатора

Признак создателя. В схеме нет столбца вроде `created_by`: `tenants` не хранит создателя,
`users` содержит `tenant_id`, `created_at`, `id` (ULID), `user_roles` связывает пользователя с
ролью. Поднятие заводит создателя первым пользователем арендатора и привязывает его через
`user_roles` к роли `owner`. Поэтому создатель определён как самый ранний пользователь
арендатора: `ORDER BY users.created_at, users.id LIMIT 1` (идентификатор ULID упорядочен по
времени и служит однозначным разрешением ничьей по `created_at`).

Переименуется ровно одна роль на арендатора: та роль с именем `admin`, что связана через
`user_roles` с этим пользователем, при отсутствии у арендатора роли `owner`; если таких ролей
несколько — первая по `roles.created_at, roles.id` (`DISTINCT ON (r.tenant_id)` с
фиксированным `ORDER BY`). Роль `admin`, не связанная с создателем, остаётся `admin`.
Побочное наблюдение: в `202609050001_foundation.up.sql` на `roles` стоит `UNIQUE (tenant_id,
name)`, так что две роли `admin` у одного арендатора схема не допускает; сужение всё равно
нужно, потому что прежняя форма переименовывала роль `admin` и тогда, когда создатель с ней не
связан, — владельцем становился не тот.

Самопроверка сужения — вторая группа в `apps/api/tests/owner-roles-migration.test.ts`:
единственный оператор `SET name = 'owner'`, выбор через подзапрос по `id IN (...)`, а не по
имени на верхнем уровне; `DISTINCT ON (r.tenant_id)` и завершающий `ORDER BY r.tenant_id,
r.created_at, r.id`; соединения с `user_roles` и `users`; подзапрос самого раннего пользователя
с `LIMIT 1`; фильтр `r.name = 'admin'` ровно один раз и защита `NOT EXISTS` по `owner`.

## 4. Две самопроверки

`apps/api/tests/permission-set-coverage.test.ts` — набор прав против того, что спрашивает апи.
Обходит все `.ts` в `apps/api/src` (кроме `permissions.ts` и `index.ts`), собирает каждое
упоминание константы `PERMISSION_*` из `permissions.ts` и каждый литерал `permission('...')`
и сверяет с `ALL_API_PERMISSIONS` в обе стороны: право, которое спрашивают, но нет в наборе, —
падение; право в наборе, которое никто не спрашивает, — падение. Якоря против пустого обхода:
`records:write` обязан найтись в `entity-records.ts`, `context:read` — в `server.ts`,
`session:revoke` — в `session.ts`; число файлов и запросов ограничено снизу. Отдельно: каждая
вывозимая константа `PERMISSION_*` входит в набор и наоборот; `DEFAULT_ROLE_PERMISSIONS.owner`
— тот же объект, что набор; прочие роли — строгие подмножества.

`apps/api/tests/select-columns-vs-migrations.test.ts` — столбцы выборок против столбцов,
которые заводят переводы. Столбцы читаются из всех `*.up.sql`: `CREATE TABLE` (записи тела
разбираются с учётом скобок, ограничения пропускаются), `ALTER TABLE ... ADD COLUMN`,
`DROP COLUMN`, `RENAME COLUMN`. Выборки берутся не из чтения кода, а из SQL, который службы
реально отправляют: `FieldDefinitionsService.list` и `get`, `EntityTypesService.list`
запускаются под контекстом запроса с записывающим клиентом, из `SELECT ... FROM
"field_definitions"` вынимаются столбцы и каждый обязан быть заведён переводом. Сверх того
списки `FIELD_DEFINITIONS_SYSTEM_COLUMNS` и `ENTITY_TYPES_SYSTEM_COLUMNS` из `@krona/db`
сверяются со столбцами переводов в обе стороны, а простые однотабличные `SELECT a, b FROM t` в
исходниках апи проверяются по тем же столбцам (среди найденных обязана быть выборка из `roles`).

## 5. Порчи

Перед каждой порчей якорь для замены встречался в файле ровно один раз; после каждой файл
возвращён `git checkout --`. Числа — из итоговой строки `Tests` полного прогона
`npx vitest run apps/api/tests`.

| Порча | Что менял | Упало |
|---|---|---|
| П0 | В строку `owner` таблицы `role_defaults` в переводе добавлено право `'billing:read'`, которого нет в коде | 3 (Tests 3 failed, 2943 passed, 6 skipped) |
| П1 | Первый шаг перевода возвращён к прежней форме `WHERE name = 'admin' AND NOT EXISTS (...)` — переименование задевает каждую роль `admin` арендатора | 4 (Tests 4 failed, 2942 passed, 6 skipped) |
| П2 | Из `ALL_API_PERMISSIONS` в `apps/api/src/permissions.ts` убрана строка `PERMISSION_RECORDS_WRITE` | 7 (Tests 7 failed, 2939 passed, 6 skipped) |
| П3 | В `FIELD_DEFINITIONS_SYSTEM_COLUMNS` в `packages/db/src/entity-type-field-queries.ts` добавлен столбец `'description'`, которого не заводит ни один перевод; выборка полей начинает его просить | 2 (Tests 2 failed, 2944 passed, 6 skipped) |

В П2 среди упавших есть проверка из замороженного `bootstrap-plan.test.ts` — она и должна
падать при исчезновении права на записи; сами файлы `bootstrap-plan.test.ts` и
`bootstrap-run.test.ts` не менялись ни одним символом.

## 6. Контрольный прогон на этой ветке

- `npx vitest run apps/api/tests`: Test Files 77 passed | 1 skipped (78); Tests 2946 passed |
  6 skipped (2952); 0 упавших; код выхода 0. До правки на этой ветке было 2926 passed | 6
  skipped (2932): прибавились 20 проверок трёх новых файлов.
- `npx eslint .`: чисто, 0 ошибок, 0 предупреждений, код выхода 0.
- Замечание: один из прогонов, запущенный одновременно с `eslint .`, дал два падения
  `ECONNRESET` в проверках ответа 413 (`body-limit.test.ts`, `security-headers-wiring.test.ts`)
  — гонка закрытия сокета под нагрузкой, к правке не относится; повторный прогон в одиночку
  зелёный, те же две проверки проходили и в исходном прогоне, и во всех четырёх прогонах с
  порчами.
- `node scripts/check-docs.mjs` после `--write-stats`: OK.

Пропущенных шесть — те же, что и до правки (Docker и caddy недоступны, прогон изоляции
заказов не запускается без базы).

## 7. Изменённые файлы

- `apps/api/src/permissions.ts` — пояснение к единственному источнику набора.
- `apps/api/src/db/bootstrap-plan.ts` — удалена константа, роли строятся единообразно,
  псевдоним-реэкспорт для замороженных проверок.
- `apps/api/migrations/202609190020_owner_permissions_and_roles.up.sql` — сужение
  переименования, наборы ролей один раз в `role_defaults`.
- `apps/api/tests/owner-roles-migration.test.ts`, `apps/api/tests/permission-set-coverage.test.ts`,
  `apps/api/tests/select-columns-vs-migrations.test.ts` — новые самопроверки.
