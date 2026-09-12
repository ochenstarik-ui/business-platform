# Foundation Build Plan — ядро как host модулей

> План сборки «основы»: что достроить в ядре (`business-platform`) и как оно граничит с
> control-plane (`krona-control-center`), чтобы к нему подключался первый модуль —
> **Конструктор сущностей**, а затем staff / procurement / communication.
> Опирается на `docs/109-PLATFORM-BLOCK-CONTRACT.md`, `docs/11-ENTITY-ENGINE.md`,
> `docs/51-CONFIGURATION-ENGINE.md`, `docs/34-MODULE-SYSTEM.md`, `docs/12-EVENT-ENGINE.md`.

## 1. Три роли (граница ответственности)

Проверено по репозиториям и авторитетным документам control-center
(`CONTROL-PLANE-BOUNDARIES.md`, `BUSINESS-PLATFORM-INTEGRATION.md`):

```text
control-center (operator control plane, control.krona.systems)
  ── каталог модулей, совместимость версий (min_platform_version), entitlements/подписки,
     installations, org-проекции, operator-audit. ССЫЛАЕТСЯ на манифесты, НЕ запускает код,
     НЕ владеет tenant/user/role. Не является Block Manifest.

business-platform (ЯДРО, tenant runtime) ← ЭТО ДОСТРАИВАЕМ
  ── источник истины: tenants/users/roles, бизнес-данные. РАНТАЙМ: монтирует модуль
     (api_prefix, permissions, entities, settings, ui_extensions), Entity Engine (кастом-поля),
     event bus, auth/RLS/tenant-изоляция.

модули (staff, procurement, communication, entity-constructor)
  ── самодостаточные пакеты; объявляют себя через module.json (== BlockManifest) + settings.schema.
     staff/procurement уже готовы по контракту; communication (omnichannel) переделать под контракт позже.
```

**Разрыв:** контракт (`@krona/contracts` `BlockManifest` + `validateBlockManifest`) есть, манифесты модулей
ему соответствуют, но в ядре **нет host-рантайма**, который читает `module.json` и монтирует блок.

## 2. Что достроить в ядре (компоненты host)

1. **Module Registry / Loader** — прочитать `module.json` → `validateBlockManifest` → резолв
   `dependencies`/`optional_dependencies` (порядок, циклы) → смонтировать. Перед монтированием —
   проверка entitlement/совместимости через порт к control-center (данные оттуда, решение — в ядре).
2. **Route mount** — поднять роуты модуля под `api_prefix` (напр. `/api/v1/staff`), закрыть 404/503 при disable.
3. **Permission registry** — зарегистрировать `permissions` модуля в RBAC ядра (`10-PERMISSIONS`).
4. **Entity Engine (рантайм) — ЯДРО, не модуль.** Хранилище и API расширяемых полей: по
   `configurable_entities` + реестру типов (`52-FIELD-TYPES-REFERENCE`) хранить системные + кастом-поля
   (JSONB/EAV, `11-ENTITY-ENGINE`), отдавать/принимать их через API. На этом рантайме работает Field Builder.
5. **Configuration Engine (рантайм)** — прочитать `settings_schema` модуля, отдать дескриптор для
   слота `settings.module → PlatformGeneratedSettings`, хранить значения (tenant-scoped, `51-CONFIGURATION-ENGINE`).
6. **Event bus** — развести `events_emitted`/`events_consumed` (`12-EVENT-ENGINE`, BullMQ+outbox/inbox,
   идемпотентность). Пример: procurement потребляет `communication.delivery.status_changed.v1`.
7. **Интеграция с control-center** — ядро эмитит события реестра модулей и org-события; control-center
   их потребляет в проекции (inbox-дедуп). Manifest в каталоге ссылается на манифест модуля, код не тянет.

**Граница внутри «Конструктора сущностей»:**
- **Entity Engine (рантайм полей)** — в ядре (пункт 4). Без него каждый модуль зависел бы от «модуля» ради
  базового хранения полей — хрупко/циклично.
- **Конструктор сущностей (модуль)** — UI-инструмент ПОВЕРХ: Field Builder (добавить/править поля, секции,
  формы) + AI-создание сущностей (`107-ENTITY-MODULE-BUILDER`). Первый подключаемый модуль.

## 3. Кирпичи уже есть

Пары наработали `@krona/db` (`quoteIdentifier`, `quoteQualifiedIdentifier`, `buildWhereEquals`,
`buildOrderByClause`, `buildInClause`, `buildSetClause`, `buildLimitOffsetClause`, `buildValuesPlaceholders`) и
`@krona/config` (env/url/секреты/слои конфига). Это ровно кирпичи для **Entity Engine** (безопасный
динамический SQL по кастом-полям) и для **loader** (чтение/слияние конфигурации модуля). Работа не пропадает —
пары разворачиваются с «ещё примитивы» на «сборку Entity Engine + loader из этих примитивов».

## 4. Порядок сборки

1. **Фундамент** (business-platform core + порт к control-center):
   Module Loader (MVP) + Entity Engine рантайм + Configuration Engine рантайм + Permission registry + Event bus.
2. **Первый модуль — Конструктор сущностей** (Field Builder UI) через loader → валидирует весь механизм.
3. **staff / procurement** (манифесты готовы) подключаются, берут поля из Конструктора.
4. **communication (omnichannel)** — переделать начисто TS-модулем под контракт; подключить.

## 5. Первые задачи (полосы)

- **пара-1 (packages/core):** `ModuleManifest` loader-ядро — распарсить+`validateBlockManifest`, резолв
  зависимостей (топосорт, детект циклов) → `Result<LoadPlan, ValidationError>`. Чистая функция на существующих типах.
- **пара-4 (packages/db):** Entity Engine — динамический безопасный `SELECT`/`INSERT`/`UPDATE` по описанию
  сущности (использует уже принятые `quote*`/`build*`). Первый кусок: `buildSelectQuery(entity, allowedFields)`.
- **пара-2 (packages/config):** загрузка+валидация `settings.schema.json` модуля → нормализованный дескриптор
  (на `validateBlockManifest`/типах полей `52`). 
- **пара-3 (apps/api):** заготовка mount-точки — регистрация роутов модуля под `api_prefix` + 404/503 по lifecycle.
- **codex-2 (apps/admin) / control-center:** слот `settings.module` — рендер настроек из дескриптора (пункт 5 host).

## 6. Ключевые решения

1. Основа = ядро (tenant runtime) + control-center (operator control plane); границы — по документам control-center.
2. Entity Engine (рантайм полей) — в ядре; Конструктор сущностей — модуль-инструмент поверх.
3. Модули подключаются к ядру через `module.json` (== `BlockManifest`) + `settings.schema`; контракт уже единый.
4. Примитивы пар конвертируются в Entity Engine и loader; пары разворачиваются на сборку фундамента.
5. Communication (omnichannel) переделывается под контракт и подключается после Конструктора.

Связанные: `109-PLATFORM-BLOCK-CONTRACT.md`, `11-ENTITY-ENGINE.md`, `51-CONFIGURATION-ENGINE.md`,
`52-FIELD-TYPES-REFERENCE.md`, `34-MODULE-SYSTEM.md`, `12-EVENT-ENGINE.md`, `10-PERMISSIONS.md`,
`107-ENTITY-MODULE-BUILDER.md`.
