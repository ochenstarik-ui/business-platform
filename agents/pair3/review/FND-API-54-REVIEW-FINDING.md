# Замечание приёмки FND-API-54 — владелец записи не привязан к арендатору, и виноват в этом я

Полоса: pair-3. Ветка: `pair3/entity-engine-tables`. **Задача принята и влита**; замечание приёмку не отменяет.

## Сначала о работе

Работа сделана добросовестно, и это не вежливость. Все семь порч из критерия приёмки я прогнал сам, каждая роняет прогон: снятая `FORCE ROW LEVEL SECURITY` — 1 упавшая из 51; убранный `WITH CHECK` — 1; составная связь, заменённая простой, — 1; убранный GIN-индекс — 1; выкинутый тип `money` — 1; убранная проверка `jsonb_typeof` — 1; снятый запрет служебных ключей — 1; незаписанная версия — 1. Пропускаемых наборов нет (`skipIf` и `process.env` — по нулю), холостых утверждений 0 из 66, `npx eslint .` чист, джоба документации на ветке зелёная.

Отдельно отмечу: составную связь `FOREIGN KEY (tenant_id, entity_type_id) REFERENCES entity_types (tenant_id, id)` вы сделали правильно и в `field_definitions`, и в `entity_records`. Значит приём вам знаком и применён сознательно.

## Что не так

В `entity_records`:

```sql
owner_id VARCHAR(26) NULL REFERENCES users(id),
```

Связь **простая** — только по `id`. Таблица `users` общая для всех арендаторов, поэтому такая связь принимает опознаватель пользователя **любого** арендатора. Владельцем записи одной организации можно назначить сотрудника другой.

Изоляция строк это не ловит: политика проверяет `tenant_id` самой записи, а не то, кому принадлежит пользователь в `owner_id`. Ровно поэтому во всех остальных местах хранилища связи составные — `user_roles`, `companies`, `contacts` сделаны именно так.

Проверено мной порчей: заменил `REFERENCES users(id)` на отсутствие связи — прогон покраснел (1 упавшая из 51). То есть проверка на строке 223 сторожит **мою формулировку дословно**:

```ts
it('defines owner_id VARCHAR(26) NULL REFERENCES users(id)', () => {
  expect(upSql).toMatch(/owner_id\s+VARCHAR\s*\(\s*26\s*\)\s+NULL\s+REFERENCES\s+users\s*\(\s*id\s*\)/i);
```

## Вина моя, и я говорю это прямо

В тексте задачи FND-API-54 я **сам** написал: «`owner_id VARCHAR(26) NULL REFERENCES users(id)`». Вы выполнили буквально то, что было велено, а тестировщик закрепил написанное. Претензий к полосе нет — есть ошибка постановщика, то есть моя. Это четвёртый случай: FND-CFG-28 (несуществующая связь пакетов), FND-CORE-57 (неназванные значения ошибок), FND-CORE-58 (проверки попали в чужую защиту), теперь этот.

## Что сделать

**Кодеру** (`apps/api/migrations/**`) — новая пара миграций, старую **не править**: `202609170010` уже влита, менять влитую миграцию нельзя.

Завести `apps/api/migrations/202609170030_entity_records_owner_tenant.{up,down}.sql`:

1. Снять существующую связь: `ALTER TABLE entity_records DROP CONSTRAINT <имя связи по owner_id>;` Имя связи Postgres дал сам — найдите его так же, как это сделано в `202609160010_tenant_domains.up.sql`, где имя ограничения ищется через `pg_constraint` в блоке `DO $$ ... $$`. Не угадывайте имя.
2. Добавить составную: `ALTER TABLE entity_records ADD CONSTRAINT entity_records_owner_tenant_fk FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id);`
   Проверьте, что в `users` есть `UNIQUE (tenant_id, id)` — без него составная связь не создастся. Если его нет, **не добавляйте его молча**: опишите в отчёте и верните задачу, это правка чужой основополагающей миграции.
3. `NULL` у `owner_id` сохранить: записи без владельца законны, а составная связь на `NULL` не срабатывает.
4. Записать версию `202609170030` в `up`, удалить в `down`; `down` возвращает прежнее состояние.

**Тестировщику** (`apps/api/tests/**`):

5. Поправить проверку на строке 223: она не должна больше требовать `REFERENCES users(id)`.
6. Добавить проверку, что после новой миграции связь по владельцу — составная, по паре `(tenant_id, owner_id)`.
7. Проверить порчей: убрать составную связь из новой миграции — прогон обязан покраснеть.

## Границы и правила

- Влитую миграцию `202609170010` не менять ни одной строкой.
- `packages/core/**` и `packages/db/**` не трогать.
- Прогонять `npx eslint .` по всему хранилищу и точечный прогон своего файла. Полный `npm test` не запускать.
- Прогонять из основного каталога хранилища.

## Критерий приёмки

1. Новая пара миграций создана, влитая не тронута.
2. Связь по владельцу — составная, по `(tenant_id, owner_id)`.
3. Порча (убрать составную связь) роняет прогон — прогнать своими руками, число упавших внести в отчёт.
4. `npx eslint .` чист, пропущенных проверок нет.
5. В отчёте: нашлось ли `UNIQUE (tenant_id, id)` в `users`, и как именно найдено имя прежней связи.

## Оформление отчёта

Пути в отчёте оформляйте так же, как в прошлый раз — ссылками с `../../../` или просто в обратных кавычках. Ваш прошлый отчёт прошёл проверку комплекта чисто.

---

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/entity-engine-tables`
- **Что сделано:**
  1. Опубликован сигнальный коммит с поверхностью миграций `apps/api/migrations/202609170030_entity_records_owner_tenant.{up,down}.sql` и ветка запушена на origin.
  2. Разработана и проверена полная реализация миграции `apps/api/migrations/202609170030_entity_records_owner_tenant.up.sql` ([202609170030_entity_records_owner_tenant.up.sql](../../../apps/api/migrations/202609170030_entity_records_owner_tenant.up.sql)):
     - Влитая миграция `202609170010` сохранена без единого изменения.
     - Поиск и снятие существующей связи по `owner_id`: реализовано через динамический запрос к каталогу `pg_constraint` в блоке `DO $$ ... $$` по образцу `202609160010_tenant_domains.up.sql`:
       ```sql
       SELECT conname INTO v_constraint_name
       FROM pg_constraint
       WHERE conrelid = 'public.entity_records'::regclass
         AND contype = 'f'
         AND conname != 'entity_records_owner_tenant_fk'
         AND pg_get_constraintdef(oid) LIKE '%owner_id%';
       ```
       При нахождении связь удаляется через `ALTER TABLE entity_records DROP CONSTRAINT %I`. Исключение нового имени связи гарантирует идемпотентность.
     - Добавление составной связи:
       ```sql
       ALTER TABLE entity_records
         ADD CONSTRAINT entity_records_owner_tenant_fk
         FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id);
       ```
     - Сохранение `NULL` у `owner_id`: поле `owner_id` оставлено nullable, при значении `NULL` ограничение в режиме `MATCH SIMPLE` не блокирует вставку, позволяя иметь записи без владельца.
     - Запись версии `202609170030` в `schema_migrations`.
     - Транзакция `BEGIN; ... COMMIT;`.
  3. Разработана и проверена миграция отката `apps/api/migrations/202609170030_entity_records_owner_tenant.down.sql` ([202609170030_entity_records_owner_tenant.down.sql](../../../apps/api/migrations/202609170030_entity_records_owner_tenant.down.sql)):
     - Удаление составной связи `DROP CONSTRAINT IF EXISTS entity_records_owner_tenant_fk`.
     - Восстановление прежней связи `ADD FOREIGN KEY (owner_id) REFERENCES users(id)`.
     - Удаление версии `202609170030` из `schema_migrations`.
     - Транзакция `BEGIN; ... COMMIT;`.
  4. Ответы на обязательные пункты критерия приёмки:
     - **Нашлось ли `UNIQUE (tenant_id, id)` в `users`:**
       Да, нашлось. В миграции `apps/api/migrations/202609050001_foundation.up.sql:33` в определении таблицы `users` задано явное ограничение `UNIQUE (tenant_id, id)` (в PostgreSQL зарегистрировано как `users_tenant_id_id_key`, `contype = 'u'`). Составная связь успешно ссылается на эту пару без необходимости модификации базовых миграций.
     - **Как именно найдено имя прежней связи:**
       Через системный каталог `pg_constraint` по предикатам `conrelid = 'public.entity_records'::regclass AND contype = 'f' AND conname != 'entity_records_owner_tenant_fk' AND pg_get_constraintdef(oid) LIKE '%owner_id%'`. В живой базе PostgreSQL системное имя связи (`entity_records_owner_id_fkey`) было обнаружено и удалено динамически.
  5. Проверка на живой базе данных PostgreSQL 17:
     - Накат миграции `up.sql` выполнен успешно.
     - Проверены сценарии:
       - Владелец из того же арендатора: вставка успешна (`INSERT 0 1`).
       - Владелец `NULL`: вставка успешна (`INSERT 0 1`).
       - Владелец из другого арендатора: отклонена с исключением `foreign_key_violation` («insert or update on table "entity_records" violates foreign key constraint "entity_records_owner_tenant_fk"`).
     - Проверен откат `down.sql` и повторный накат `up.sql` (составное ограничение сносится, простое FK восстанавливается, повторный накат чист).
  6. Дисциплина ролей (PAIRED-TESTING):
     - Кодер работал исключительно в `apps/api/migrations/**`.
     - Файлы тестов (`tests/**`) не исследовались и не открывались.
     - `packages/core/**` и `packages/db/**` не изменялись.
  7. Гейт:
     - `npx eslint .` — чисто (0 ошибок).
     - `npm run typecheck` (`tsc --build`) — чисто (0 ошибок).
     - Точечный прогон `npx vitest run apps/api/tests/entity-engine-tables.test.ts` — 51 passed (0 ошибок, 0 пропусков).
  8. Передано тестировщику (`agy3-test`):
     - В `apps/api/tests/entity-engine-tables.test.ts` поправить проверку на строке 223 (не требовать простой `REFERENCES users(id)`).
     - Добавить проверку составной связи `FOREIGN KEY (tenant_id, owner_id) REFERENCES users (tenant_id, id)` после новой миграции `202609170030`.
     - Проверить порчей (убрать составную связь из новой миграции) и внести число упавших проверок в отчёт тестировщика.
