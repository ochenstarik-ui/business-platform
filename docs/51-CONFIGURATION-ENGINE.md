# 51 — Configuration / Metadata Engine

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Назначение и принцип

Configuration Engine — фундаментальный слой платформы, который позволяет администраторам настраивать бизнес-сущности, их поля, карточки, таблицы и формы без изменения исходного кода.

Ключевой принцип:
> Entity Metadata → Fields → Relations → Layouts → Views → Permissions → Validation

UI любого модуля строится на основе metadata, а не хардкодится.

Поддерживаемые системные сущности (минимальный список, все должны поддерживать Configuration Engine):
- Customer (Клиент), Contact (Контакт), Company (Компания), Lead (Лид), Deal (Сделка)
- Product (Товар/Услуга), Order (Заказ), Supplier (Поставщик), PurchaseOrder (Закупка)
- Warehouse (Склад), Task (Задача), Project (Проект), Payment (Платёж)
- Expense (Расход), Employee (Сотрудник), Document (Документ)
- ProductionOrder (Производственный заказ), PurchaseRequest (Заявка на закупку)
- DeliveryOrder (Доставка)
- И все Custom Entities

## 2. Три уровня схемы

### Platform Invariants (нельзя изменить через Configuration Engine)
Техническая основа, нарушение которой сломает систему:
- `id`, `tenant_id`, `created_at`, `updated_at`, `deleted_at` — все таблицы
- `amount` + `currency_code` в финансовых транзакциях
- Stock Ledger references (`movement.product_id`, `movement.warehouse_id`)
- Order `customer_id`, `order_id` в `order_lines`
- Audit log поля
- Permission system поля (`role_id`, `permission_id`, `user_id`)
- Tenant ownership поля

### Configurable System Schema
Стандартные поля, которые администратор может настроить:
- Изменить display label (например: «Customer» → «Пациент» или «Гость»)
- Скрыть из интерфейса (но не удалить физически)
- Сделать необязательным (если поле Optional System)
- Изменить порядок отображения
- Добавить в группу/секцию
- Изменить placeholder и description
- Настроить видимость по ролям

Для каждого системного поля определить режим:
- `REQUIRED_SYSTEM` — нельзя скрыть, нельзя удалить (`id`, `tenant_id`)
- `OPTIONAL_SYSTEM` — можно скрыть, нельзя удалить (`description`, `notes`)
- `CONFIGURABLE_SYSTEM` — можно переименовать label, изменить порядок, visibility

### Custom Schema
Полностью пользовательские поля и сущности. Администратор полностью контролирует.

## 3. Field Builder

Раздел: `Настройки → Сущности → [Название сущности] → Поля`

Доступные операции:
- Просматривать системные поля (с указанием режима)
- Добавлять пользовательские поля
- Редактировать пользовательские поля
- Скрывать поля из интерфейса
- Включать скрытые поля
- Менять display label
- Менять description, placeholder, tooltip
- Менять порядок (drag-and-drop)
- Группировать поля в секции
- Перемещать поля между секциями
- Делать поле обязательным / необязательным
- Задавать значение по умолчанию
- Задавать validation rules
- Задавать visibility conditions (conditional fields)
- Задавать required conditions (conditional required)
- Задавать field-level permissions (View / Create / Edit)
- Указывать: searchable, filterable, sortable, exportable, analytics-enabled
- Указывать: доступно ли через API, доступно ли для import/export

### Field Identifier — два имени

Каждое поле имеет:

1. **Technical Key** (stable, snake_case) — используется в API, автоматизациях, коде, интеграциях. После начала использования поля нельзя изменить без миграции.
   Пример: `delivery_date`, `custom_vip_level`

2. **Display Label** — произвольный текст, который видит пользователь. Администратор может менять в любой момент без последствий.
   Пример: «Дата доставки», «VIP уровень»

API-контракт строится на technical key. Изменение label не ломает API.

## 4. Field Lifecycle

Жизненный цикл поля:
```
Active → Disabled → Archived → [Deleted]
```

- **Active** — поле активно, отображается и используется
- **Disabled** — поле скрыто из UI, данные сохранены, может быть реактивировано
- **Archived** — поле недоступно, данные сохранены, восстановление возможно в течение 90 дней
- **Deleted** — данные удалены безвозвратно

### Предупреждения перед удалением

Перед переводом поля в Archived/Deleted система показывает:
- Сколько записей содержат данные в этом поле
- Используется ли поле в Automation правилах
- Используется ли в сохранённых фильтрах
- Используется ли в отчётах и аналитике
- Используется ли в формулах других полей
- Используется ли в API интеграциях (webhook payload)
- Используется ли в шаблонах (email, документы)
- Используется ли в CMS компонентах
- Используется ли в Layout (карточка, форма)

### Восстановление поля

В течение 90 дней после архивирования — поле можно восстановить вместе с данными.
После перехода в Deleted — данные удалены, восстановление невозможно.

## 5. Conditional Fields

Динамическая видимость полей на основе условий:

```json
{
  "field_key": "inn",
  "visible_when": {
    "operator": "AND",
    "conditions": [
      { "field": "customer_type", "op": "eq", "value": "company" }
    ]
  }
}
```

Примеры:
- Если `customer_type = company` → показать ИНН, КПП, юр. адрес
- Если `delivery_method = courier` → показать адрес, подъезд, этаж, домофон
- Если `payment_type = installment` → показать количество платежей, график

Операторы условий: `eq`, `neq`, `in`, `not_in`, `gt`, `lt`, `is_empty`, `is_not_empty`

## 6. Conditional Required

Обязательность поля может зависеть от условия:

```json
{
  "field_key": "deal_amount",
  "required_when": {
    "conditions": [
      { "field": "deal_stage", "op": "eq", "value": "won" }
    ]
  }
}
```

Пример: поле «Сумма сделки» становится обязательным только когда статус = «Выиграна».

## 7. Field-Level Permissions

Для каждого поля можно задать:
- **View** — кто может видеть значение поля
- **Create** — кто может задавать значение при создании
- **Edit** — кто может изменять значение

Права задаются через Role или через Permission Policy.

Пример:
- `purchase_price` field: View = [Manager_Purchases, Director] / Create = same / Edit = [Manager_Purchases]
- `margin_percent` field: View = [Director, Analyst] / Create = system (calculated) / Edit = none

Field-level permissions проверяются на backend. Frontend только скрывает для UX, но backend не вернёт данные если права нет.

## 8. Card Builder (Layout Builder)

Раздел: `Настройки → Сущности → [Сущность] → Layout`

Администратор может:
- Добавлять/убирать поля на карточке
- Создавать именованные **Секции** (например: «Основное», «Контакты», «Финансы»)
- Создавать **Вкладки** (Tabs) для разбивки объёмных карточек
- Создавать **Колонки** (1, 2 или 3 колонки в секции)
- Создавать **Collapsible Sections** (сворачиваемые секции)
- Задавать ширину полей (full, half, third)
- Добавлять **Виджеты** (activity timeline, комментарии, файлы, задачи, связанные сущности, история изменений)
- Настраивать порядок виджетов
- Определять видимость секций/вкладок по ролям

### Структура Layout:

```
Layout
├── Tab: «Основное»
│   ├── Section: «Информация» (2 колонки)
│   │   ├── Field: name (full width)
│   │   ├── Field: phone (half)
│   │   ├── Field: email (half)
│   │   └── Field: company (full)
│   └── Section: «Дополнительно» (collapsible)
│       ├── Field: source
│       └── Field: birthday
├── Tab: «Финансы»
│   └── Section: «Финансовые данные»
│       ├── Field: credit_limit
│       └── Widget: related_payments
└── Tab: «Активность»
    ├── Widget: activity_timeline
    └── Widget: comments
```

## 9. Form Builder

Форма создания и форма редактирования настраиваются отдельно от карточки.

Администратор определяет:
- Какие поля показывать при создании (как правило, меньше чем в карточке)
- Порядок полей в форме
- Обязательность полей в контексте формы
- Значения по умолчанию

Пример:
- **Форма создания клиента**: имя, телефон, источник (3 поля)
- **Карточка клиента**: 20+ полей

## 10. View / List Engine (Universal Table Builder)

Все списки в Business Platform строятся на едином View Engine, который получает Entity Metadata и строит:
- Column Selector (выбор колонок)
- Table (таблица с данными)
- Filters (фильтры по полям)
- Sorting (сортировка)
- Saved Views (сохранённые представления)
- Export (с учётом текущих настроек)
- Bulk Actions (массовые действия)

Один универсальный компонент обслуживает: CRM, Commerce, Inventory, Finance, Production, Tasks — всё.

### Column Selector

Кнопка «Настроить колонки» → панель с:
- Все доступные поля сущности (с учётом field-level permissions)
- Checkbox включить/выключить колонку
- Drag-and-drop изменение порядка
- Изменение ширины
- Закрепление колонки (pin left/right)
- «Сбросить к умолчаниям»

Все поля (включая custom fields) автоматически появляются в Column Selector.

### Saved Views

Представление сохраняет:
- Выбранные колонки
- Порядок и ширину колонок
- Закреплённые колонки
- Активные фильтры
- Сортировку
- Группировку
- Тип отображения (Table / Kanban / Calendar / etc.)

Типы представлений:
- **Personal View** — только для текущего пользователя
- **Shared View** — для команды/роли/всей организации
- **Default View** — устанавливается администратором для роли

Пример сохранённых представлений клиентов:
- «Все клиенты» (default)
- «Мои клиенты» (фильтр: manager = текущий пользователь)
- «VIP» (фильтр: vip = true)
- «Без активности 90 дней»

### Inline Editing

В таблице пользователь может редактировать допустимые поля прямо в строке:
- Клик на ячейку → редактируемое поле
- Поддерживается для: Text, Select, Date, Boolean, User, Status, Rating
- Inline edit — это полноценное изменение сущности (проходит через бизнес-логику, triggers automation, записывается в audit log)
- Проверяются field-level permissions: если нет Edit права — ячейка не кликабельна

### Bulk Editing

Пользователь выбирает несколько строк → появляется панель массовых действий:
- Сменить менеджера (для всех выбранных)
- Изменить статус
- Добавить/убрать тег
- Экспортировать выбранные
- Архивировать
- Удалить
- Custom automation actions

### Related Data в таблицах

Таблица может выводить поля связанных сущностей на один уровень глубины:
- `customer.company.name` — название компании клиента
- `order.customer.phone` — телефон клиента из заказа

Глубина ограничена одним уровнем для производительности. Запросы оптимизируются через JOIN, не N+1.

### View Types (режимы отображения)

Для каждой сущности администратор определяет доступные виды:
- **Table** — стандартная таблица (все сущности)
- **Kanban** — для сущностей со статусами/стадиями (Deal, Task, Order)
- **Cards** — сетка карточек (Product, Contact)
- **Calendar** — для сущностей с датами (Task, DeliveryOrder, Appointment)
- **Timeline** — Gantt для Project, Task
- **Map** — для сущностей с геолокацией (DeliveryOrder, Store, Warehouse)
- **Tree** — для иерархических структур (Category, Department, BOM)

### Aggregates и Grouping

- Группировка по любому Select/Status/User полю
- Агрегаты для числовых колонок: SUM, AVG, MIN, MAX, COUNT
- Server-side: все операции (filter, sort, group, search, paginate) выполняются на сервере

### Export Current View

Экспорт учитывает:
- Текущие колонки
- Текущий фильтр
- Сортировку
- Field-level permissions (недоступные поля не попадают в экспорт)
- Форматы: CSV, XLSX

## 11. Custom Relations

Администратор может создавать связи между сущностями:
- One-to-One: `Клиент ↔ Паспорт`
- One-to-Many: `Клиент → Автомобили`
- Many-to-Many: `Товар ↔ Теги`

При создании relation:
- Указывается entity A и entity B
- Тип связи
- Display label (как называть связь в интерфейсе)
- Виджет связанных объектов появляется в Card Layout автоматически

## 12. Custom Entities

Администратор может создать новую сущность полностью через UI:
`Настройки → Сущности → Создать сущность`

Настройки новой сущности:
- Technical name (snake_case, permanent)
- Display name (множественное и единственное число)
- Icon
- Поля
- Relations
- Статусная машина (опционально)
- Права доступа

После создания автоматически генерируется:
- REST API endpoint (`GET/POST/PUT/DELETE /api/v1/{entity}`)
- List view с Column Selector
- Card view
- Create/Edit form
- Permission definitions
- Events (`entity.created`, `entity.updated`, `entity.deleted`)
- Audit log
- Search indexing
- Import/Export поддержка
- Automation triggers/conditions
- Analytics dimensions

## 13. Automatic Metadata API

Custom fields и custom entities автоматически доступны через Metadata API:

```
GET /api/v1/meta/entities
→ список всех сущностей (системных и кастомных)

GET /api/v1/meta/entities/customer/fields
→ список всех полей Customer с типами, validation, permissions

GET /api/v1/meta/entities/customer/layouts
→ описание карточки и форм

GET /api/v1/meta/entities/customer/views
→ описание saved views
```

Добавление custom field не требует создания нового API endpoint. Поле автоматически появляется в ответах существующего endpoint сущности.

## 14. Schema Audit и Versioning

Все изменения схемы журналируются:

```json
{
  "event": "schema.field_added",
  "entity": "customer",
  "actor": "user_admin_ivan",
  "timestamp": "2026-08-12T14:31:00Z",
  "detail": {
    "field_key": "loyalty_level",
    "field_type": "select",
    "options": ["bronze", "silver", "gold"]
  }
}
```

Сохраняется история:
- Добавления полей
- Изменения свойств полей
- Удаления/архивирования
- Изменения layouts
- Изменения relations
- Добавления/удаления сущностей

Критические изменения (удаление поля с данными) требуют подтверждения и создают точку восстановления.

## 15. Интеграция с другими подсистемами

| Подсистема | Интеграция |
|---|---|
| **Automation Engine** | Все поля (включая custom) доступны в triggers, conditions, actions автоматически |
| **Analytics** | Custom поля с флагом `analytics_enabled` появляются как dimensions/metrics |
| **Search** | Поля с флагом `searchable` индексируются автоматически |
| **Import/Export** | Поля с флагом `exportable` доступны в шаблонах импорта/экспорта |
| **API** | Все active поля возвращаются в API ответах |
| **Notifications** | Custom поля доступны в шаблонах уведомлений как переменные |
| **Reports** | Custom поля появляются в Report Builder |

## 16. Архитектурные ограничения

- Максимум 200 custom fields на одну сущность (performance limit)
- Максимум 100 custom entities на тенанта (license limit, настраивается)
- Глубина related data в таблицах: 1 уровень
- Conditional logic: максимум 10 условий в одном rule
- Изменение technical key поля после создания — только через migration tool (не через UI)

Администратор не может:
- Удалить Platform Invariant поля
- Создать поле с техническим именем, совпадающим с системным (`id`, `created_at`, `tenant_id`)
- Создать circular dependency в Formula fields
- Выдать себе права через field permissions выше, чем его роль

---

## Диаграммы

### Иерархия конфигурации
```mermaid
graph TD
    A[Entity Definition] --> B[Field Definitions]
    A --> C[Relation Definitions]
    A --> D[Layout Definitions]
    A --> E[View Definitions]
    B --> F[Field Properties]
    F --> F1[Type]
    F --> F2[Validation Rules]
    F --> F3[Visibility Conditions]
    F --> F4[Required Conditions]
    F --> F5[Field Permissions]
    D --> D1[Sections]
    D1 --> D2[Field Placement]
    D1 --> D3[Widgets]
    E --> E1[Saved Views]
    E1 --> E2[Columns]
    E1 --> E3[Filters]
    E1 --> E4[Sorts]
```

### Field Lifecycle
```mermaid
stateDiagram-v2
    [*] --> Active: Create Field
    Active --> Disabled: Hide from UI
    Disabled --> Active: Re-enable
    Disabled --> Archived: Archive
    Archived --> Active: Restore (within 90 days)
    Archived --> Deleted: Delete Permanently
    Deleted --> [*]
```

### Metadata-driven UI Flow
```mermaid
sequenceDiagram
    participant Admin
    participant ConfigEngine
    participant MetadataStore
    participant FrontendApp
    participant User

    Admin->>ConfigEngine: Добавить поле «VIP уровень» к Customer
    ConfigEngine->>MetadataStore: Сохранить FieldDefinition
    ConfigEngine->>MetadataStore: Обновить EntitySchema version
    Note over MetadataStore: Schema invalidated in cache

    User->>FrontendApp: Открыть список Клиентов
    FrontendApp->>MetadataStore: GET /meta/entities/customer/fields
    MetadataStore->>FrontendApp: EntitySchema с новым полем
    FrontendApp->>User: Column Selector содержит «VIP уровень»
    User->>FrontendApp: Включить колонку «VIP уровень»
    FrontendApp->>User: Таблица с новой колонкой
```
