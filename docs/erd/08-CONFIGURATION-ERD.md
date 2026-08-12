# 08 — Configuration Engine ERD

В данном документе представлена диаграмма сущностей (Entity-Relationship Diagram) Configuration Engine для платформы Business Platform, а также архитектурные подходы к хранению данных, индексированию и версионированию схемы.

## Entity-Relationship Diagram

Ниже представлена полная схема хранения метаданных (конфигурации) сущностей, полей, связей, представлений и логов изменений, а также таблиц, хранящих непосредственно значения пользовательских записей.

```mermaid
erDiagram
    entity_definitions ||--o{ field_definitions : "contains"
    entity_definitions ||--o{ relation_definitions : "source for"
    entity_definitions ||--o{ relation_definitions : "target for"
    entity_definitions ||--o{ layout_definitions : "has"
    entity_definitions ||--o{ view_definitions : "has"
    entity_definitions ||--o{ custom_entity_records : "defines"
    entity_definitions ||--o{ schema_changelog : "audited by"
    
    field_definitions ||--o{ field_option_values : "has options (for selects)"
    
    view_definitions ||--o{ user_view_preferences : "customized by"

    entity_definitions {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(100) technical_name
        JSONB display_name_singular
        JSONB display_name_plural
        VARCHAR(50) icon
        BOOLEAN is_system
        BOOLEAN is_active
        INTEGER schema_version
        TIMESTAMPTZ created_at
    }

    field_definitions {
        ULID id PK
        ULID tenant_id FK
        ULID entity_definition_id FK
        VARCHAR(100) technical_key
        JSONB display_label
        JSONB description
        JSONB placeholder
        VARCHAR(50) field_type
        JSONB field_config
        VARCHAR(30) system_mode
        VARCHAR(20) status
        BOOLEAN is_required
        JSONB required_conditions
        JSONB default_value
        JSONB validation_rules
        JSONB visibility_conditions
        INTEGER field_order
        VARCHAR(100) group_name
        BOOLEAN is_searchable
        BOOLEAN is_filterable
        BOOLEAN is_sortable
        BOOLEAN is_exportable
        BOOLEAN is_analytics_enabled
        BOOLEAN is_api_accessible
        JSONB permissions
        TIMESTAMPTZ archived_at
        TIMESTAMPTZ deleted_at
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    field_option_values {
        ULID id PK
        ULID field_definition_id FK
        VARCHAR(100) option_key
        JSONB display_label
        VARCHAR(9) color
        INTEGER sort_order
        BOOLEAN is_default
        BOOLEAN is_active
    }

    relation_definitions {
        ULID id PK
        ULID tenant_id FK
        ULID source_entity_id FK
        ULID target_entity_id FK
        VARCHAR(100) technical_key
        JSONB display_label
        VARCHAR(20) relation_type
        JSONB inverse_label
        BOOLEAN is_system
        TIMESTAMPTZ created_at
    }

    layout_definitions {
        ULID id PK
        ULID tenant_id FK
        ULID entity_definition_id FK
        VARCHAR(20) layout_type
        VARCHAR(100) name
        BOOLEAN is_default
        ULID role_id FK
        JSONB schema
        INTEGER schema_version
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    view_definitions {
        ULID id PK
        ULID tenant_id FK
        ULID entity_definition_id FK
        VARCHAR(20) view_type
        JSONB name
        BOOLEAN is_default
        BOOLEAN is_system
        VARCHAR(20) visibility
        ULID owner_user_id FK
        ULID owner_team_id FK
        ULID owner_role_id FK
        JSONB columns
        JSONB filters
        JSONB sorts
        JSONB grouping
        JSONB aggregates
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    user_view_preferences {
        ULID id PK
        ULID user_id FK
        ULID tenant_id FK
        ULID entity_definition_id FK
        ULID active_view_id FK
        JSONB column_overrides
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    schema_changelog {
        ULID id PK
        ULID tenant_id FK
        ULID entity_definition_id FK
        VARCHAR(50) change_type
        VARCHAR(100) entity_type
        ULID target_id
        ULID actor_user_id FK
        JSONB before_snapshot
        JSONB after_snapshot
        TIMESTAMPTZ created_at
    }

    custom_entity_records {
        ULID id PK
        ULID tenant_id FK
        ULID entity_definition_id FK
        JSONB data
        VARCHAR(50) status
        ULID created_by FK
        ULID updated_by FK
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
        TIMESTAMPTZ deleted_at
    }

    system_entity_custom_fields {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(100) entity_type
        ULID entity_id FK
        VARCHAR(100) field_key
        TEXT value_text
        NUMERIC(20,6) value_number
        BOOLEAN value_boolean
        DATE value_date
        TIMESTAMPTZ value_datetime
        JSONB value_json
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }
```

## 1. Хранение значений кастомных полей (Typed Columns)

В Business Platform существует два подхода к хранению данных:
1. **Кастомные сущности (`custom_entity_records`)** — все данные хранятся в едином поле `data (JSONB)`. Это обеспечивает гибкость, но требует создания GIN-индексов по JSON-путям.
2. **Расширение системных сущностей (`system_entity_custom_fields`)** — когда пользователь добавляет кастомное поле (например, "Размер скидки") к жестко заданным системным объектам платформы (Customer, Order, Product). 

В таблице `system_entity_custom_fields` применяется **Typed Columns подход (EAV с типизированными значениями)**. Вместо того чтобы сохранять всё как строку или огромный JSON, мы используем отдельные колонки под базовые типы (`value_text`, `value_number`, `value_date` и т.д.).
- **Преимущество**: Это позволяет применять строгую типизацию на уровне PostgreSQL и создавать B-Tree индексы (например, для диапазонов `value_number > 100` или `value_date BETWEEN X AND Y`), что делает фильтрацию, агрегацию и сортировку кастомных полей на системных сущностях невероятно быстрой по сравнению с кастомным парсингом.

## 2. Схема Layout (Layout Schema JSONB)

Поле `schema` в таблице `layout_definitions` описывает то, как форма (создания, просмотра или редактирования) должна рендериться на фронтенде. Платформа использует концепцию Grid-системы.

Пример структуры `schema`:
```json
{
  "tabs": [
    {
      "id": "tab_main",
      "label": "Основная информация",
      "sections": [
        {
          "id": "sec_general",
          "title": "Общие данные",
          "columns": 2,
          "fields": [
            { "field_key": "first_name", "colspan": 1, "readonly": false },
            { "field_key": "last_name", "colspan": 1, "readonly": false },
            { "field_key": "customer_type", "colspan": 2, "readonly": false }
          ]
        }
      ]
    }
  ],
  "sidebar": [
    {
      "id": "sec_meta",
      "title": "Системные данные",
      "fields": [
        { "field_key": "status", "readonly": true },
        { "field_key": "created_at", "readonly": true }
      ]
    }
  ]
}
```

## 3. Схема представлений (View Columns JSONB)

Таблица `view_definitions` описывает сохраненные конфигурации таблиц или списков. Поле `columns` определяет порядок, ширину и видимость полей.

Пример структуры `columns`:
```json
[
  {
    "field_key": "id",
    "visible": true,
    "pinned": "left",
    "width": 100
  },
  {
    "field_key": "first_name",
    "visible": true,
    "pinned": null,
    "width": 250
  },
  {
    "field_key": "internal_notes",
    "visible": false,
    "pinned": null,
    "width": 300
  }
]
```
Эта базовая структура может быть переопределена конкретным пользователем через `user_view_preferences.column_overrides`.

## 4. Стратегия индексирования

Платформа автоматически управляет индексами при конфигурации полей:
- **`system_entity_custom_fields`**:
  Создается составной уникальный индекс: `(tenant_id, entity_type, entity_id, field_key)`.
  Для поиска создаются частичные индексы. Например: `CREATE INDEX idx_secf_text ON system_entity_custom_fields (tenant_id, entity_type, field_key, value_text) WHERE value_text IS NOT NULL;`.
- **`custom_entity_records`**:
  При отметке поля как `is_filterable=true` в `field_definitions`, Configuration Engine автоматически создает GIN индекс для JSONB: `CREATE INDEX idx_custom_data_field ON custom_entity_records USING GIN ((data -> 'field_key'));`. Для строковых полей, где важен паттерн-матчинг (LIKE), применяется `gin_trgm_ops`.

## 5. Версионирование и откаты (Schema Changelog)

Таблица `schema_changelog` является иммутабельным журналом аудита. Каждое изменение в схеме данных (добавление поля, изменение типа, обновление макета) фиксируется с созданием `before_snapshot` и `after_snapshot`.

**Сценарии применения (Rollback Scenarios)**:
1. **Audit (Аудит)**: Просмотр того, кто и когда изменил форму или удалил поле.
2. **Safe Rollback**: Если администратор случайно удалил поле (`is_active = false`), платформа не выполняет `DROP COLUMN` или удаление JSON-ключей, а лишь помечает поле как удаленное (Soft Delete) и скрывает его. Благодаря `schema_changelog`, можно найти снапшот состояния поля до удаления и выполнить функцию "Restore Field", которая восстановит конфигурацию из `before_snapshot`, моментально возвращая доступ к историческим данным.
3. **Migration Replay**: Позволяет синхронизировать конфигурацию между средами (например, из Sandbox Tenant в Production Tenant), проигрывая лог изменений.
