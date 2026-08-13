# Контекстная Карта (Context Map)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

В данном документе описывается разделение Business Platform на Ограниченные Контексты (Bounded Contexts) в соответствии с принципами Domain-Driven Design (DDD). Контекстная карта помогает понять, какие модули существуют, за что они отвечают и как взаимодействуют друг с другом.

## Ограниченные Контексты (Bounded Contexts)

### Identity & Access (Идентификация и Доступ)
- **Сущности:** User, Role, Permission, Session, ApiKey.
- **Обязанности:** Аутентификация пользователей, управление ролями (RBAC/ABAC), проверка прав доступа, безопасность, сессии, MFA.

### Organization (Организация)
- **Сущности:** Tenant, Organization, Branch (Филиал), Department (Отдел), Employee.
- **Обязанности:** Управление структурой компании, изоляция данных (multi-tenancy), настройки воркспейса.

### CRM (Управление взаимоотношениями)
- **Сущности:** Lead, Contact, Company, Deal, Pipeline, Activity (Звонки, Встречи, Письма).
- **Обязанности:** Ведение клиентской базы, воронки продаж, история взаимодействия, конверсия лидов.

### Commerce (Коммерция и Продажи)
- **Сущности:** Product (Каталог), Price, Cart, Order, Payment.
- **Обязанности:** Управление каталогом товаров (вариации, атрибуты), ценообразование, оформление заказов (B2B/B2C), управление статусами заказов, платежи.

### Inventory (Складской учет)
- **Сущности:** Warehouse, StockItem, StockMovement, Reservation.
- **Обязанности:** Учет остатков, управление складами, инвентаризация, резервирование товаров под заказы, списание.

### Procurement (Закупки)
- **Сущности:** Supplier, PurchaseOrder, GoodsReceipt.
- **Обязанности:** Работа с поставщиками, формирование заказов на закупку, приемка товаров на склад.

### Production (Производство)
- **Сущности:** BillOfMaterials (BOM), Recipe, ProductionOrder, WorkCenter.
- **Обязанности:** Спецификации (состав изделия), планирование производства, списание сырья, оприходование готовой продукции.

### Finance (Финансы)
- **Сущности:** Account, Transaction, Invoice, Expense, P&L.
- **Обязанности:** Учет движения денежных средств, выставление счетов, учет расходов, финансовая аналитика.

### CMS (Контент)
- **Сущности:** Page, Post, ContentType, Media, SiteBuilder.
- **Обязанности:** Управление веб-контентом, блоги, лендинги, конструктор сайтов для внешних витрин.

### Tasks & Projects (Задачи и Проекты)
- **Сущности:** Task, Subtask, Project, TimeEntry, Board.
- **Обязанности:** Трекинг задач, управление проектами (Agile/Waterfall), учет рабочего времени, канбан-доски.

### Marketing (Маркетинг)
- **Сущности:** Segment, Campaign, Promotion, Loyalty.
- **Обязанности:** Сегментация аудитории, email/sms кампании, программы лояльности, промокоды.

### Communications (Коммуникации)
- **Сущности:** Thread, Message, Channel (Email, SMS, WhatsApp).
- **Обязанности:** Единый инбокс, отправка и получение сообщений клиентам, интеграция с мессенджерами.

### Automation (Автоматизация)
- **Сущности:** Workflow, Trigger, Condition, Action.
- **Обязанности:** Визуальный конструктор бизнес-процессов, триггеры (например, "при создании лида отправить email").

### Integration (Интеграции)
- **Сущности:** Connector, SyncJob, WebhookEndpoint.
- **Обязанности:** Обмен данными со сторонними системами (1C, Stripe, почтовые сервисы), настройка Webhooks.

### Analytics (Аналитика)
- **Сущности:** Metric, Dimension, Report, Dashboard.
- **Обязанности:** Сбор метрик, OLAP-сводки, построение графиков и пользовательских дашбордов.

### Notifications (Уведомления)
- **Сущности:** Notification, Channel, Preference.
- **Обязанности:** Доставка push/in-app/email уведомлений пользователям системы.

### Platform Core (Платформенное Ядро)
- **Сущности:** Entity Engine, Event, File, Comment, AuditLog, SearchIndex.
- **Обязанности:** Базовые системные примитивы, полнотекстовый поиск, прикрепление файлов к любым сущностям, аудит изменений.

## Отношения Контекстов (Context Relationships)

В модульном монолите связи между контекстами строго формализованы:
- **Partnership (Партнерство):** Контексты проектируются вместе, синергично (например, CRM и Tasks).
- **Customer-Supplier (Клиент-Поставщик):** Один контекст (Downstream) зависит от API другого (Upstream). Например, Commerce запрашивает данные о ценах, а Finance обрабатывает платежи для Commerce.
- **Conformist (Конформист):** Downstream-контекст полностью принимает модель Upstream-контекста без трансляции (часто применяется при использовании Platform Core).
- **Anti-corruption Layer (ACL):** Слой трансляции, который изолирует ядро системы от моделей внешних систем (особенно актуально в Integration контексте).

## Диаграмма Контекстной Карты (Mermaid)

```mermaid
graph TD
    %% Core Services
    Core[Platform Core]
    Identity[Identity & Access]
    Org[Organization]
    
    %% Business Domains
    CRM[CRM]
    Commerce[Commerce]
    Inventory[Inventory]
    Finance[Finance]
    Marketing[Marketing]
    Tasks[Tasks & Projects]
    Production[Production]
    Procurement[Procurement]
    CMS[CMS]
    
    %% Supporting
    Comms[Communications]
    Automate[Automation]
    Analytics[Analytics]
    Notify[Notifications]
    Integrate[Integration]

    %% Relationships (Downstream --> Upstream)
    CRM --> Identity
    CRM --> Org
    Commerce --> Identity
    Commerce --> Org
    
    Commerce -.->|Customer-Supplier| CRM
    Inventory -.->|Customer-Supplier| Commerce
    Finance -.->|Customer-Supplier| Commerce
    Finance -.->|Customer-Supplier| Procurement
    Production -.->|Customer-Supplier| Inventory
    Procurement -.->|Customer-Supplier| Inventory
    
    Marketing -.->|Customer-Supplier| CRM
    Marketing -.->|Customer-Supplier| Commerce
    
    CMS -.->|Partnership| Commerce
    
    Automate -.-> Core
    Notify -.-> Identity
    Analytics -.-> Core
    Integrate -.-> Core
    
    Tasks -.-> Core
    Comms -.-> CRM
```

## Shared Kernel (Общее Ядро)

Shared Kernel включает только те элементы, которые абсолютно необходимы всем контекстам и чье изменение влияет на всю систему. В Business Platform Shared Kernel минимизирован и содержит:
- **Базовые типы (Value Objects):** `Money`, `Currency`, `Address`, `EmailAddress`, `PhoneNumber`.
- **Идентификаторы:** `ULID` (Universally Unique Lexicographically Sortable Identifier) в качестве формата первичных ключей.
- **Интерфейсы событий (Domain Events):** Базовые контракты сообщений (например, `IEvent`).
- **Базовые ошибки:** `DomainError`, `NotFoundError`, `ValidationException`.
- Прямое переиспользование сущностей (например, использование сущности `Order` из модуля Commerce модулем Inventory) запрещено. Взаимодействие происходит через DTO или события.

## Паттерны Интеграции между Контекстами

1. **Synchronous RPC (Локальный вызов сервиса):** В монолите это прямой вызов публичного интерфейса другого модуля (например, `crmService.getCustomerById(id)`).
2. **Asynchronous Events (Событийная модель):** Публикация событий в Event Bus (например, `OrderCreated`). Подписчики реагируют на события без блокировки основного процесса.
3. **Data Replication / Cache:** (Редко) Дублирование ключей или минимально необходимых данных (например, `customerName` внутри `Order` для оптимизации запросов), чтобы избежать постоянных JOIN-запросов между разными схемами/модулями.
