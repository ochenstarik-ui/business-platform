# Архитектурный Обзор (Architecture Overview)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Документ описывает фундаментальную архитектуру Business Platform, ключевые паттерны, потоки данных и технологический стек. Платформа проектируется с нуля как современное, масштабируемое и расширяемое SaaS/On-Premise решение.

## Высокоуровневая Архитектура Системы

```mermaid
architecture-beta
    group api(cloud)[API Layer]
    group core(server)[Core Platform]
    group domain(server)[Domain Layer]
    group infra(database)[Infrastructure]
    
    service rest(server)[REST API] in api
    service wss(server)[WebSockets] in api
    
    service auth(server)[Auth & Tenancy] in core
    service events(server)[Event Bus] in core
    service audit(server)[Audit & Permissions] in core
    
    service crm(server)[CRM Module] in domain
    service commerce(server)[Commerce] in domain
    service finance(server)[Finance] in domain
    service inventory(server)[Inventory] in domain
    
    service pg(database)[PostgreSQL] in infra
    service redis(database)[Redis] in infra
    service s3(database)[S3 Storage] in infra
    
    rest:R --> auth:L
    wss:R --> events:L
    auth:B --> crm:T
    auth:B --> commerce:T
    events:B --> crm:T
    
    crm:B --> pg:T
    commerce:B --> pg:T
    inventory:B --> pg:T
```

## Архитектурный Стиль: Модульный Монолит (Modular Monolith)

Выбранный архитектурный стиль — **Modular Monolith** с границами, готовыми к сервисной архитектуре (service-ready boundaries).

### Почему НЕ микросервисы с первого дня:
1. **Сложность развертывания и инфраструктуры:** Требует оркестрации (Kubernetes), распределенной трассировки, сложного Service Mesh.
2. **Размер команды:** Микросервисы эффективны для распределения независимых команд. На старте продуктивнее работать в единой кодовой базе.
3. **Преждевременная оптимизация:** Затраты на сериализацию/десериализацию, обработку распределенных транзакций (Saga pattern) и согласованность данных неоправданно высоки на ранних этапах.
4. **Сложность рефакторинга границ:** В монолите переместить логику из одного модуля в другой — это просто рефакторинг. В микросервисах — сложный миграционный проект.

### Когда выделять отдельные сервисы:
- Когда конкретный модуль требует **независимого масштабирования** по ресурсам (например, тяжелые генераторы отчетов или обработка видео).
- Когда модулю нужен **другой технологический стек** (например, Python для Machine Learning компонентов).
- Когда размер команды превышает оптимальный для работы в одной кодовой базе, и есть четко очерченная граница контекста.

## Многослойная Архитектура (Layer Architecture)

Система разделена на четко определенные слои с однонаправленными зависимостями:

### 1. Infrastructure Layer (Инфраструктурный слой)
Обеспечивает физическое хранение и передачу данных.
- **Database:** PostgreSQL (основное хранилище).
- **Cache:** Redis.
- **Queue:** BullMQ (построен поверх Redis).
- **Storage:** S3-совместимое хранилище (AWS S3, MinIO).
- **Email/SMS:** Интеграции с провайдерами связи (SendGrid, Twilio).

### 2. Core Platform Layer (Платформенное ядро)
Базовые механизмы, используемые всеми доменами.
- **Auth & Sessions:** Аутентификация, JWT, управление сессиями.
- **Tenancy:** Изоляция данных арендаторов (Multi-tenant SaaS).
- **Permissions (RBAC/ABAC):** Роли и гранулярные права доступа.
- **Audit & Logging:** Журнал аудита действий пользователей.
- **Events (Event Bus):** Внутренние события для слабосвязанной архитектуры.
- **Files & Media:** Общий сервис для управления загруженными файлами.

### 3. Domain Layer (Доменный слой)
Слой бизнес-логики, состоящий из слабосвязанных модулей.
- **CRM:** Лиды, Контакты, Компании, Сделки, Воронки.
- **Commerce:** Продукты, Цены, Корзины, Заказы.
- **Inventory:** Склады, Остатки, Движение товаров.
- **Finance:** Счета, Транзакции, P&L.
- **CMS:** Страницы, Контент, Конструктор сайтов.

### 4. API Layer (Слой представления)
Интерфейсы взаимодействия с внешним миром.
- **REST API:** Основной и единственный протокол Pilot 1 (JSON, OpenAPI 3.1).
- **GraphQL:** Возможный будущий BFF-слой для сложных агрегаций. В Pilot 1 не реализуется (ADR-005, `01-SCOPE.md`).
- **Webhooks:** Для интеграции со сторонними сервисами.

### 5. Frontend Layer (Клиентский слой)
- **React SPA:** Основное бизнес-приложение (Dashboard/Admin).
- **SSR (Next.js):** Для CMS и публичных витрин с требованиями SEO.

## Модульная Система

Каждый доменный модуль строго изолирован:
- Имеет четкие **Public Contracts** (Интерфейсы и DTO), через которые взаимодействует с другими модулями.
- Прямой доступ к базе данных чужого модуля запрещен. Вызов данных происходит либо через сервисный API, либо асинхронно через события.
- Модули публикуют и подписываются на **Domain Events**.

## Жизненный цикл запроса (Request Lifecycle)

1. **Routing:** HTTP-запрос попадает на API Router.
2. **Authentication Middleware:** Проверка токена (JWT/Session). Извлечение `userId` и `tenantId`.
3. **Authorization Middleware:** Проверка прав (Permissions/Roles) на конкретный эндпоинт.
4. **Validation:** Проверка тела запроса (DTO, Zod/Class-validator).
5. **Controller:** Прием валидных данных, вызов доменного сервиса (Service/Use Case).
6. **Transaction / Domain Logic:** Выполнение бизнес-правил, взаимодействие с базой (Repository / Query Builder).
7. **Event Emitting:** Публикация доменных событий (например, `OrderCreated`).
8. **Response formatting:** Отправка JSON ответа клиенту.

## Поток Событий (Event Flow Diagram)

Взаимодействие модулей через шину событий (Event Bus) для обеспечения слабой связанности.

```mermaid
sequenceDiagram
    participant API as API Layer
    participant Commerce as Commerce Module
    participant EventBus as Event Bus
    participant Inventory as Inventory Module
    participant Notification as Notification Module

    API->>Commerce: POST /api/orders
    Commerce->>Commerce: Create Order (Status: Pending)
    Commerce->>EventBus: Emit OrderCreatedEvent
    Commerce-->>API: 201 Created (Order ID)
    
    EventBus-->>Inventory: Trigger OrderCreatedHandler
    Inventory->>Inventory: Reserve Stock
    alt Stock Available
        Inventory->>EventBus: Emit StockReservedEvent
        EventBus-->>Commerce: Trigger StockReservedHandler
        Commerce->>Commerce: Update Order (Status: Confirmed)
    else Stock Unavailable
        Inventory->>EventBus: Emit StockReservationFailedEvent
        EventBus-->>Commerce: Trigger StockReservationFailedHandler
        Commerce->>Commerce: Update Order (Status: Failed)
    end

    EventBus-->>Notification: Trigger (Any Event)
    Notification->>Notification: Send Email/Push if configured
```

## Технологический Стек

| Компонент | Технология | Обоснование |
|-----------|------------|-------------|
| **Backend** | Node.js + TypeScript | Единый язык с фронтендом, огромная экосистема, высокая скорость разработки. |
| **Database** | PostgreSQL | Надежность, поддержка JSONB, полнотекстовый поиск, транзакционность. |
| **Cache** | Redis | Быстрое in-memory хранилище для сессий, кэша, очередей. |
| **Queue** | BullMQ | Redis-backed очереди для фоновых задач (рассылки, импорты, генерация отчетов). |
| **Search** | PostgreSQL FTS + Meilisearch | Встроенный поиск PG для базовых задач; Meilisearch опционально для typo-tolerance и скорости. |
| **Storage** | S3-compatible (AWS S3, MinIO) | Универсальный интерфейс хранения файлов; MinIO для On-Premise развертываний. |
| **Frontend** | React + TypeScript | Отраслевой стандарт, большая экосистема UI-компонентов. |
| **Real-time** | WebSocket (Socket.io) | Двунаправленная связь для уведомлений, чатов, live-обновлений дашбордов. |
| **AI** | AI Gateway (BYOAI), pgvector | Провайдер-независимый слой ИИ: клиент подключает собственные модели; агенты отделены от LLM. Целевая архитектура, вне Pilot 1 (`100-AI-GATEWAY`, ADR-016). |

## Архитектура Развертывания

- **SaaS Cloud:** Кластер Docker-контейнеров (ECS или Kubernetes), управляемая БД (RDS Cloud SQL), управляемый Redis (ElastiCache), балансировщики нагрузки (ALB).
- **On-Premise:** Docker Compose для малого бизнеса или Helm Charts для корпоративных Enterprise клиентов (интегрировано в их приватное облако).
- **CI/CD:** GitHub Actions / GitLab CI. Автоматическое тестирование, линтинг, сборка образов, деплой на staging/production.

## Ключевые Архитектурные Решения (Key ADRs)

*В будущем здесь будут ссылки на полные Architecture Decision Records.*

1. **ADR-001:** Использование Modular Monolith вместо Microservices.
2. **ADR-002:** Единая база данных с логическим разделением Tenant по колонке `tenant_id` **и** Row-Level Security (RLS) как независимым уровнем защиты, без Separate Databases (`architecture-decisions.yaml` → `database.multitenancy: shared_schema_tenant_id_rls`).
3. **ADR-003:** Асинхронное взаимодействие модулей через In-Memory Event Bus (в рамках одного инстанса) и Redis (для меж-инстансного взаимодействия) при масштабировании.
4. **ADR-004:** Приоритет API-First разработки (OpenAPI/Swagger).
