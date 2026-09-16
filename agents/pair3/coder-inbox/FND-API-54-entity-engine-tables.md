# FND-API-54 — таблицы Entity Engine: типы сущностей, определения полей, записи

Полоса: pair-3. Пакет: `apps/api`. Ветка: `pair3/entity-engine-tables`.

Основание: пункт 4 раздела «Что достроить в ядре» плана `docs/FOUNDATION-BUILD-PLAN.md` и ER-диаграмма `docs/11-ENTITY-ENGINE.md`. Это **первый кусок фундамента**, а не мелкая доделка: без хранилища полей не поедет ни Конструктор сущностей, ни один модуль.

## Что не так

Кастомные поля сегодня существуют только точечно: у `companies` и `contacts` есть колонка `custom_fields JSONB`, а список полей зашит в код (`COMPANY_FIELDS = ['id','name','tax_number',...] as const`). Каждая новая сущность требует новой миграции и новой правки кода — то есть расширяемых полей как механизма **нет**.

Проверено мной поиском по всему дереву: `entity_types`, `field_definitions`, `entity_records` — **ноль вхождений** в коде и в миграциях. Таблиц нет, дубля не будет.

При этом обе половины уже написаны и ждут: в ядре — `buildEntitySchema`, `validateEntityRecord`, `validateFieldDefinition`, `entitySchemaAllowedFields`; в `packages/db` — `buildScopedSelectQuery`, `buildScopedInsertQuery`, `buildCustomFieldColumns`. Между ними пусто: **хранить негде**.

## Решение о хранилище принято, спорить не нужно

`docs/11-ENTITY-ENGINE.md` (строка 35) называет выбор прямо: **гибридная модель JSONB + типизированные виртуальные колонки**. Системные поля — физические колонки, кастомные — одна колонка `fields` типа `JSONB`, поиск через GIN-индекс.

Поэтому в этой задаче: **значения кастомных полей живут в `entity_records.fields` (JSONB)**. Колонки `cf_<ключ>` из `buildCustomFieldColumns` — это виртуальные колонки следующего шага, **в этой задаче их не делать и функцию не трогать**. Я называю это явно, потому что в прошлый раз (FND-CORE-57) не назвал конкретику, и полоса встала на двадцати падениях. Расхождений быть не должно.

## Что сделать

Одна пара миграций `apps/api/migrations/202609170010_entity_engine.{up,down}.sql` по образцу `202609160010_tenant_domains.up.sql` — тот же стиль, те же средства защиты.

Три таблицы:

1. **`entity_types`** — тип сущности арендатора.
   - `id VARCHAR(26) PRIMARY KEY` (ULID, как везде в хранилище);
   - `tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id)`;
   - `slug VARCHAR(63) NOT NULL` — машинное имя, правило как у ключа поля: `^[a-z][a-z0-9_]{0,62}$`, проверить через `CHECK`;
   - `name VARCHAR(255) NOT NULL`;
   - `is_system BOOLEAN NOT NULL DEFAULT false`;
   - `created_at`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP`;
   - `UNIQUE (tenant_id, slug)` — два типа с одним именем у одного арендатора недопустимы;
   - `UNIQUE (tenant_id, id)` — нужен для составной внешней связи, как сделано в `companies`.

2. **`field_definitions`** — определение поля типа.
   - `id VARCHAR(26) PRIMARY KEY`, `tenant_id VARCHAR(26) NOT NULL`;
   - `entity_type_id VARCHAR(26) NOT NULL`, связь **составная**: `FOREIGN KEY (tenant_id, entity_type_id) REFERENCES entity_types (tenant_id, id)` — ровно как `companies`/`contacts` связаны между собой. Простая ссылка на `id` позволила бы привязать поле к типу чужого арендатора;
   - `key VARCHAR(63) NOT NULL` с тем же `CHECK` на формат;
   - `field_type VARCHAR(16) NOT NULL CHECK (field_type IN ('text','integer','boolean','date','datetime','money','json'))` — набор берётся из `packages/core/src/field-definition.ts`, ничего не выдумывать и не расширять;
   - `is_required BOOLEAN NOT NULL DEFAULT false`;
   - `validation_rules JSONB NOT NULL DEFAULT '{}'::jsonb` с `CHECK (jsonb_typeof(validation_rules) = 'object')` — как сделано для `custom_fields` в `companies`;
   - `UNIQUE (tenant_id, entity_type_id, key)` — повтор ключа внутри типа недопустим;
   - служебные ключи запретить на уровне `CHECK`: `key NOT IN ('id','tenant_id','created_at','updated_at','deleted_at','version')`. Набор взят из `RESERVED_KEYS` того же модуля ядра.

3. **`entity_records`** — сама запись.
   - `id VARCHAR(26) PRIMARY KEY`, `tenant_id VARCHAR(26) NOT NULL`;
   - `entity_type_id VARCHAR(26) NOT NULL` со **составной** связью на `entity_types (tenant_id, id)`;
   - `fields JSONB NOT NULL DEFAULT '{}'::jsonb` с `CHECK (jsonb_typeof(fields) = 'object')`;
   - `owner_id VARCHAR(26) NULL REFERENCES users(id)`;
   - `created_at`, `updated_at`, `deleted_at TIMESTAMPTZ NULL` — мягкое удаление, как в остальных таблицах;
   - `UNIQUE (tenant_id, id)`;
   - индекс под выборку: `(tenant_id, entity_type_id, id)`;
   - **GIN-индекс** по `fields` — это прямо названо в документе как средство поиска по кастомным полям.

Для **каждой** из трёх таблиц:
- `ENABLE ROW LEVEL SECURITY` и `FORCE ROW LEVEL SECURITY`;
- политика `tenant_isolation` с `USING (tenant_id = current_tenant_id())` и `WITH CHECK (tenant_id = current_tenant_id())`;
- `GRANT SELECT, INSERT, UPDATE, DELETE ... TO krona_app`.

`INSERT INTO schema_migrations (version) VALUES ('202609170010');` в конце `up`, симметричное удаление в `down`. `down` снимает всё созданное в обратном порядке (`DROP TABLE IF EXISTS` сначала `entity_records`, затем `field_definitions`, затем `entity_types`).

## Границы и правила

- Кодер правит только `apps/api/migrations/**` (и при необходимости `apps/api/src/**`), тестировщик — только `apps/api/tests/**`.
- `packages/core/**` и `packages/db/**` **не трогать**: набор типов полей и служебных ключей оттуда только читается глазами и повторяется в `CHECK`.
- `buildCustomFieldColumns` и колонки `cf_*` — не в этой задаче.
- Существующие миграции не менять, `companies`/`contacts` не переделывать.
- Прогонять `npx eslint .` по всему хранилищу; задачу проверять точечным прогоном своего файла проверок. Полный `npm test` не запускать.
- Прогонять из основного каталога хранилища `C:/Users/Ochenstarik/Agent_projects/business-platform`.

## Проверки

Набор `apps/api/tests/entity-engine-tables.test.ts` — текстовые проверки миграции, как это уже сделано в `apps/api/tests/order-amount-breakdown.test.ts`. **Не заводить набор, отключаемый переменной окружения**: такой набор всегда пропускается и ничего не доказывает (за это уже было замечание по FND-API-52).

Проверять обязательно:
1. Все три таблицы создаются; у всех трёх включена и принудительна изоляция строк, у всех трёх есть политика `tenant_isolation` с обеими частями — `USING` и `WITH CHECK`.
2. Связи `field_definitions` и `entity_records` на `entity_types` — **составные, по паре `(tenant_id, …)`**, а не по одному `id`.
3. Набор типов поля в `CHECK` совпадает с семью типами ядра, ни больше ни меньше.
4. Служебные ключи запрещены `CHECK`-ом, и в списке ровно шесть имён из `RESERVED_KEYS`.
5. GIN-индекс по `fields` присутствует.
6. Версия `202609170010` записывается в `up` и удаляется в `down`; `down` удаляет три таблицы в обратном порядке.

## Критерий приёмки

1. `npx eslint .` чист, прогон своего файла проверок зелёный, пропущенных проверок нет.
2. Утверждения безусловные: ни одного `expect` внутри `if` без броска для сужения типа.
3. Каждая из этих порч обязана ронять прогон:
   - у любой из трёх таблиц убрана `FORCE ROW LEVEL SECURITY`;
   - в политике `tenant_isolation` убрана часть `WITH CHECK`;
   - составная связь заменена на простую ссылку `REFERENCES entity_types(id)`;
   - из набора типов поля выкинут один тип (например `money`);
   - `jsonb_typeof(fields) = 'object'` убрано;
   - GIN-индекс убран;
   - версия не записывается в `schema_migrations`.
4. **Проверять себя порчей до отправки.** В отчёт вносить только то, что видел красным своими глазами: испортить миграцию, прогнать, убедиться в красноте, вернуть через `git checkout -- apps/api/migrations/<файл>`.
5. В отчёте: число утверждений и по каждой порче — число упавших проверок.

## Если что-то в задаче окажется неверным

Задачу ставил я, и в двух прошлых случаях ошибался именно я (FND-CFG-28 — несуществующая связь пакетов, FND-CORE-57 — неназванные значения ошибок). Если увидите, что требование противоречит хранилищу или уже принятым решениям, — **не подгоняйте под него**, верните задачу с диагнозом в `rework`. Это дешевле, чем встроенная в фундамент ошибка.
