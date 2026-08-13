# Движок Сущностей (Entity Engine)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Данный документ описывает ядро Business Platform — **Entity Engine**. Это механизм, который позволяет пользователям платформы (tenant-ам) создавать собственные бизнес-сущности, поля, связи, настраивать правила валидации, формулы и представления (views) без написания кода (No-Code подход). Вся остальная система (CRM, ERP, HRM) опирается на этот слой.

## Назначение Entity Engine

Entity Engine обеспечивает:
* Динамическое создание пользовательских объектов (Custom Entities) поверх стандартных таблиц базы данных.
* Возможность добавления любых кастомных полей (Custom Fields) к системным сущностям (`Product`, `Customer`, `Order`).
* Единый REST API (OpenAPI 3.1) для работы со всеми типами сущностей — системными и пользовательскими. GraphQL-слой возможен в будущем как BFF, но в baseline не входит (ADR-005).
* Настройку UI, фильтров и валидаций.

## Стратегия хранения кастомных полей

Был проведен анализ подходов к хранению динамических атрибутов в реляционной СУБД:

1. **EAV (Entity-Attribute-Value)**
   * *Плюсы*: Гибкость, легко добавлять новые атрибуты.
   * *Минусы*: Огромные проблемы с производительностью при множественных `JOIN`, сложность построения фильтров, неэффективные индексы, "распухание" таблиц.
2. **Dynamic columns (по колонке на атрибут)**
   * *Плюсы*: Отличная производительность, нативная типизация.
   * *Минусы*: Ограничение на количество колонок, тяжелые миграции (ALTER TABLE), schema explosion в Multi-tenant архитектуре.
3. **Separate typed value tables** (Отдельные таблицы под типы значений `string_values`, `int_values`)
   * *Плюсы*: Типизация сохраняется, индексы работают.
   * *Минусы*: Всё еще EAV-подобная сложность запросов.
4. **JSON/JSONB в PostgreSQL**
   * *Плюсы*: Чрезвычайная гибкость (NoSQL в SQL), нет миграций, индексы (GIN).
   * *Минусы*: Отсутствие Foreign Key ограничений внутри JSON, сложности со строгой типизацией.

**РЕШЕНИЕ (DECISION)**: Выбрана гибридная модель **JSONB + Typed Virtual Columns**.
Статичные и наиболее часто используемые общие поля выносятся в физические колонки таблиц. Вся специфика и динамические кастомные поля (Custom Fields) сохраняются в одной колонке `fields` типа `JSONB`.
*Для обеспечения высокой производительности поиска и фильтрации используются индексы GIN над ключами JSONB. При необходимости особо частых выборок по конкретным кастомным полям, PostgreSQL позволяет создавать функциональные индексы (Expression Indexes) для извлеченных JSON-свойств.*
Данный подход обеспечивает идеальный баланс между производительностью и гибкостью, что критично для Multi-tenant SaaS решения, где у каждой компании своя структура данных.

## Архитектура метаданных

### 1. EntityType (Определение типа сущности)
Определяет саму сущность.
* `id` (UUID)
* `tenant_id` (UUID)
* `name` (String, системное имя, e.g., 'invoice')
* `plural_name` (String)
* `icon`, `color` (Стилизация в UI)
* `description` (String)
* `is_system` (Boolean, true для базовых модулей)
* `slug` (URL-safe идентификатор)
* `api_enabled`, `search_enabled`, `audit_enabled` (Boolean flags)
* `default_view`, `default_sort` (JSON)
* `created_by`, `created_at`

### 2. FieldDefinition (Определение поля)
Описывает атрибуты сущности.
* `id` (UUID)
* `entity_type_id` (UUID)
* `tenant_id` (UUID)
* `name` (String, ключ в JSONB)
* `label` (String, отображаемое имя)
* `description` (String)
* `field_type` (Enum: `text`, `number`, `money`, `date`, `datetime`, `boolean`, `select`, `multi_select`, `relation`, `file`, `formula`, `computed`, `lookup`)
* `is_required`, `is_unique`, `is_readonly` (Boolean)
* `default_value` (JSON)
* `validation_rules` (JSON: min, max, pattern/regex, custom)
* `options` (JSON, для полей select/multi_select)
* `formula` (String, если поле вычисляемое)
* `relation_config` (JSON, если поле relation)
* `display_order` (Int), `group` (String)
* `permissions` (JSON, field-level access)

### 3. Entity Record (Сама запись данных)
Физическая таблица `entity_records`.
* `id` (ULID — лексикографически сортируемый идентификатор для оптимизации индексов)
* `entity_type_id` (UUID)
* `tenant_id` (UUID)
* `fields` (JSONB — хранилище значений кастомных полей)
* `created_by`, `updated_by` (UUID)
* `created_at`, `updated_at`, `deleted_at` (Timestamps, Soft Delete)
* `owner_id`, `team_id` (UUID, для Record-level permissions)
* `tags` (Array of Strings)
* `version` (Int, Optimistic Locking / защита от коллизий)

### 4. Связи (Relations)
Определение и хранение связей между сущностями.
**RelationDefinition**:
* `id`, `tenant_id`
* `from_entity_type_id`, `to_entity_type_id`
* `relation_type` (Enum: `one-to-one`, `one-to-many`, `many-to-many`)
* `name`, `reverse_name`
* `cascade_delete` (Boolean)

**Relation** (Физическая таблица связей `relations`):
* `id`, `relation_definition_id`, `tenant_id`
* `from_entity_id`, `to_entity_id`
* `metadata` (JSONB, хранит контекст связи, позицию `position`, `notes`)
* `created_at`, `created_by`

## Механизмы обработки данных

### Validation engine
Срабатывает перед сохранением записи (Backend middleware):
* Проверка на обязательность (`is_required`).
* Проверка соответствия типам.
* Валидация по регулярному выражению (`pattern`).
* Граничные условия (`min`/`max` для чисел, длина строк, проверка диапазонов дат).
* Проверка уникальности (`is_unique`) в рамках `tenant_id`. Реализуется через уникальный индекс по JSONB-выражению (через PostgreSQL B-Tree expression index).
* Cross-field валидация (если поле A = X, то поле B обязательно).

### Formula engine
Обеспечивает вычисляемые атрибуты:
* **Computed fields**: Вычисление значений (`Amount = Price * Quantity`).
* **Функции**: `SUM()`, `COUNT()`, `IF()`, `CONCAT()`, `DATE_DIFF()`.
* **Rollup fields**: Агрегация данных связанных сущностей (например, сумма всех оплат по договору).
* Поддержка автопересчета: Entity Engine выстраивает граф зависимостей. При изменении базового поля триггерится (на уровне Node.js background jobs) пересчет зависимых computed/rollup полей.

## Система представлений (Views System)

Представления (Views) позволяют пользователям по-разному отображать набор записей.
* `View`: `id`, `entity_type_id`, `name`, `type` (`table`, `kanban`, `calendar`, `gallery`, `list`).
* `ViewColumn`: Видимые колонки, ширина (`width`), порядок сортировки.
* `ViewFilter`: Сохраненные фильтры (`field`, `operator`, `value`).
* `ViewSort`: Настройки сортировки.
* `ViewGroup`: Поля для группировки строк.
* Права: `personal views` (только для автора), `shared views` (для команд/всего tenant).

## Массовые операции (Bulk Actions)

* **Bulk Update**: Изменение значения конкретного поля у множества записей.
* **Bulk Delete/Archive**: Массовое удаление.
* **Bulk Export/Tag/Assign**: Присвоение тегов, назначение ответственных, экспорт.
* *Реализация*: Для выборки > 1000 записей задача помещается в очередь (Redis/BullMQ) и выполняется в фоновом режиме (Background processing), оповещая пользователя через WebSocket по завершении.

## API для кастомных сущностей

RESTful API автоматически генерируется для всех `EntityType`.
* `GET /api/v1/entities/{entity_type_slug}` — List (поддержка фильтрации `?filter[fields.status]=active&sort=-created_at`).
* `GET /api/v1/entities/{entity_type_slug}/{id}` — Retrieve.
* `POST /api/v1/entities/{entity_type_slug}` — Create.
* `PATCH /api/v1/entities/{entity_type_slug}/{id}` — Update (Partial update).
* `DELETE /api/v1/entities/{entity_type_slug}/{id}` — Delete.

## Система событий (Events Emitted)

Entity Engine публикует события через общую Job/Event Infrastructure платформы (transactional outbox + BullMQ, ADR-004):
* `entity.created`, `entity.updated`, `entity.deleted` (с payload: полная запись).
* `entity.field_changed` (с указанием `old_value` и `new_value`).
* События метаданных: `entity_type.created`, `field_definition.created`.

## Индексирование и Поиск

1. **База данных**: GIN индексы на колонке `fields` типа JSONB для быстрого поиска по атрибутам. Функциональные индексы для уникальных полей.
2. **Full-text search**: Использование `to_tsvector` PostgreSQL для базового полнотекстового поиска по основным текстовым полям.
3. **Advanced Search**: Синхронизация данных с Meilisearch / Elasticsearch через обработчики событий `entity.created`/`updated`.

## Аудит и История (History / Audit)

* Включено на уровне `EntityType` (флаг `audit_enabled`).
* Таблица `entity_history` хранит лог всех изменений (Snapshot данных до и после).
* Формат: `id`, `record_id`, `changed_by`, `action`, `changes_jsonb`, `timestamp`.
* Доступно в UI в панели детализации записи (Timeline).

## Импорт / Экспорт

* **Импорт (CSV/XLSX)**: Пошаговый мастер в UI с маппингом колонок файла на `FieldDefinition`. Стратегии дедубликации (Skip, Update, Error) по уникальным ключам. Фоновая обработка через воркеры.
* **Экспорт**: Экспорт данных на основе `ViewFilter` (экспортируется то, что видит пользователь) с поддержкой форматов CSV/XLSX.

---

## ER-диаграмма таблиц Entity Engine

```mermaid
erDiagram
    TENANT ||--o{ ENTITY_TYPE : "owns"
    ENTITY_TYPE ||--o{ FIELD_DEFINITION : "has"
    ENTITY_TYPE ||--o{ ENTITY_RECORD : "instantiates"
    ENTITY_TYPE ||--o{ VIEW : "has"
    
    ENTITY_RECORD ||--o{ ENTITY_HISTORY : "tracked in"
    
    RELATION_DEFINITION }o--|| ENTITY_TYPE : "from"
    RELATION_DEFINITION }o--|| ENTITY_TYPE : "to"
    
    RELATION_DEFINITION ||--o{ RELATION : "defines"
    RELATION }o--|| ENTITY_RECORD : "from_entity"
    RELATION }o--|| ENTITY_RECORD : "to_entity"

    ENTITY_TYPE {
        uuid id PK
        uuid tenant_id FK
        string name
        string slug
        boolean is_system
        jsonb default_view
    }

    FIELD_DEFINITION {
        uuid id PK
        uuid entity_type_id FK
        string name
        string field_type
        boolean is_required
        jsonb validation_rules
    }

    ENTITY_RECORD {
        ulid id PK
        uuid entity_type_id FK
        uuid tenant_id
        jsonb fields
        uuid owner_id
        timestamp created_at
    }

    RELATION_DEFINITION {
        uuid id PK
        uuid tenant_id
        uuid from_entity_type_id FK
        uuid to_entity_type_id FK
        string relation_type
    }

    RELATION {
        uuid id PK
        uuid relation_definition_id FK
        ulid from_entity_id FK
        ulid to_entity_id FK
        jsonb metadata
    }

    VIEW {
        uuid id PK
        uuid entity_type_id FK
        string name
        string type
        jsonb config
    }
    
    ENTITY_HISTORY {
        uuid id PK
        ulid entity_record_id FK
        uuid changed_by
        jsonb changes
        timestamp created_at
    }
```

---

## Связь с Configuration Engine

Entity Engine — это **низкоуровневый механизм хранения и доступа** к данным. Над ним располагается **Configuration Engine** ([51-CONFIGURATION-ENGINE](./51-CONFIGURATION-ENGINE.md)) — высокоуровневый слой для администраторов:

| Слой | Ответственность |
|---|---|
| **Entity Engine** | Хранение значений custom fields, API-контракт, schema versioning |
| **Configuration Engine** | Field Builder, Card Builder, Form Builder, View / List Engine, Saved Views |

### Разделение ответственности

```
┌─────────────────────────────────────────────┐
│          Configuration Engine               │
│  Field Builder · Card Builder · View Engine │
│       Form Builder · Saved Views            │
├─────────────────────────────────────────────┤
│             Entity Engine                   │
│   Custom field storage · API contract       │
│   Schema versioning · Type system           │
├─────────────────────────────────────────────┤
│            PostgreSQL                       │
│  JSONB fields · GIN indexes · RLS           │
└─────────────────────────────────────────────┘
```

### Жизненный цикл изменения

1. **Администратор** в Field Builder добавляет поле `vip_level` к `Customer`
2. **Configuration Engine** записывает `FieldDefinition` в `field_definitions`
3. **Entity Engine** автоматически включает поле в API-ответы
4. **Frontend** через `useEntitySchema('customer')` получает обновлённую схему
5. **Automation Engine** автоматически видит поле в condition builder
6. **Analytics** предлагает поле как измерение (если `is_analytics_enabled = true`)

### Инварианты Entity Engine

Независимо от настроек Configuration Engine, Entity Engine всегда защищает:
- `id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at`
- Типы данных соответствуют объявленному типу поля
- Tenant isolation: все запросы фильтруются по `tenant_id`
- Soft delete: удалённые записи не возвращаются без явного флага
