# Event Engine (Движок событий)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Философия модели событий (Event Model Philosophy)

Движок событий (Event Engine) лежит в основе архитектуры Business Platform. Главный принцип системы: **все значимые изменения состояния (state changes) порождают доменные события (Domain Events)**.

Использование событийно-ориентированной архитектуры (Event-Driven Architecture) решает следующие ключевые задачи:
*   **Слабая связность (Decoupling) модулей**: Модули (например, CRM и Commerce) не вызывают друг друга напрямую. Они реагируют на события, что позволяет развивать систему в концепции "Modular Monolith First" с перспективой легкого перехода к микросервисам.
*   **Триггеры для автоматизации**: События служат идеальным источником запуска пользовательских и системных сценариев автоматизации (Automation Engine).
*   **Аудит и безопасность**: Журнал событий обеспечивает 100% прозрачность действий в системе.
*   **Аналитика**: Асинхронное обновление метрик, денормализованных проекций для дашбордов.

---

## 2. Структура события (Event Structure)

Все события в системе следуют единой стандартизированной схеме. События сериализуются в JSON.

```typescript
interface DomainEvent {
  id: string; // ULID для обеспечения лексикографической сортировки и уникальности
  type: string; // Тип события, например 'order.created'
  version: number; // Версия схемы события (по умолчанию 1)
  tenant_id: string; // Идентификатор тенанта (изоляция данных)
  occurred_at: string; // Временная метка ISO 8601 UTC
  actor: {
    type: 'user' | 'system' | 'api_client' | 'automation';
    id: string; // ID инициатора действия
  };
  subject: {
    type: string; // Тип сущности, над которой совершено действие (например, 'Order')
    id: string; // ID сущности
  };
  payload: Record<string, unknown>; // Специфичные для события данные (delta или слепок)
  metadata: {
    correlation_id: string; // Сквозной ID для отслеживания цепочки вызовов
    causation_id?: string; // ID события, которое стало причиной данного события
    ip_address?: string; // IP-адрес инициатора
    user_agent?: string; // User-Agent инициатора
  };
}
```

---

## 3. Каталог доменных событий (Event Catalog)

Ниже представлен базовый каталог доменных событий по модулям платформы:

### Identity & Access
*   `user.created`, `user.updated`, `user.deleted`
*   `user.login`, `user.logout`
*   `user.password_changed`, `user.mfa_enabled`

### Organization (Организационная структура)
*   `org.created`, `org.updated`
*   `member.added`, `member.removed`

### CRM (Управление клиентами)
*   `lead.created`, `lead.converted`
*   `contact.created`, `contact.updated`
*   `company.created`
*   `deal.created`, `deal.stage_changed`, `deal.won`, `deal.lost`
*   `activity.created`

### Commerce (Электронная коммерция)
*   `product.created`, `product.updated`, `product.published`
*   `cart.created`, `cart.item_added`
*   `order.created`, `order.confirmed`, `order.paid`, `order.shipped`, `order.completed`, `order.cancelled`
*   `payment.received`, `payment.failed`
*   `refund.created`

### Inventory (Склад и учет)
*   `stock.received`, `stock.reserved`, `stock.released`, `stock.transferred`, `stock.adjusted`, `stock.level_low`
*   `inventory_count.completed`

### Finance (Финансы)
*   `transaction.created`
*   `payment.received`
*   `expense.created`
*   `budget.exceeded`

### CMS (Контент)
*   `page.published`, `page.unpublished`
*   `form.submitted`

### Tasks (Задачи и проекты)
*   `task.created`, `task.assigned`, `task.completed`, `task.overdue`

### Automation (Автоматизация)
*   `workflow.triggered`, `workflow.completed`, `workflow.failed`

### System (Системные)
*   `import.completed`, `export.completed`, `backup.completed`

### Collaboration
*   `message.sent`, `message.deleted`
*   `file.uploaded`, `file.deleted`
*   `calendar_event.created`, `calendar_event.updated`

### Document Intelligence
*   `document.recognized`, `external_file.detected`
*   `supplier.matched`

---

## 4. Архитектура шины событий (Event Bus Architecture)

Событийная шина Business Platform имеет два уровня маршрутизации:

1.  **Internal (in-process) Event Bus**: Синхронная диспетчеризация (через EventEmitter/MediatR-like паттерн). Используется для side-эффектов, которые должны быть выполнены в рамках одного запроса (например, каскадное обновление in-memory кэша).
2.  **Async Event Bus (Redis / BullMQ)**: Асинхронная очередь сообщений для выполнения тяжелых фоновых задач, отправки Webhooks, инициации Workflow в Automation Engine и доставки уведомлений.
3.  **Event Persistence**: Все события постоянно хранятся в PostgreSQL в таблице `event_log`.
4.  **Гарантии упорядоченности**: События доставляются и обрабатываются строго по порядку (Ordering guarantees) в рамках ключа маршрутизации `tenant_id + subject.id`.

### Диаграмма потока событий (Event Flow)

```mermaid
graph TD
    Client["API Client / UI"] -->|HTTP Request| API["API Controller"]
    API --> Domain["Domain Service (e.g. OrderService)"]
    
    subgraph Modular Monolith
        Domain -->|1. State Change| DB[(PostgreSQL)]
        Domain -->|2. Commit| Outbox["Outbox Table"]
        
        Relay["Outbox Relay (Background Job)"] -->|Poll / Listen| Outbox
        Relay -->|3. Publish| AsyncBus["Redis / BullMQ (Async Bus)"]
    end
    
    AsyncBus --> Consumer1["Automation Engine"]
    AsyncBus --> Consumer2["Webhook Service"]
    AsyncBus --> Consumer3["Notification Service"]
    AsyncBus --> Consumer4["Analytics / Search Service"]
    
    Consumer1 -->|Trigger Workflow| Actions["Execute Actions"]
    Consumer2 -->|HTTP POST| External["External System"]
```

---

## 5. Паттерн публикации: Transactional Outbox

Чтобы гарантировать отсутствие потери данных в случае сбоя брокера (Redis/BullMQ), платформа использует паттерн **Transactional Outbox**. События генерируются внутри доменных сервисов (Domain Services) сразу после успешного изменения состояния.

1. Бизнес-логика изменяет сущность (например, `Order`).
2. В той же транзакции базы данных создается запись в таблице `outbox`.
3. Транзакция фиксируется (Commit). Обеспечивается атомарность: либо данные и событие сохранены, либо нет.
4. Фоновый процесс (Outbox Relay) считывает события из таблицы `outbox` и отправляет их в Async Bus.
5. После успешной публикации событие помечается как обработанное или удаляется из `outbox`.

### Диаграмма Transactional Outbox Flow

```mermaid
sequenceDiagram
    participant API
    participant OrderService
    participant DB as PostgreSQL
    participant OutboxRelay as Outbox Relay
    participant MessageBroker as Redis/BullMQ

    API->>OrderService: POST /orders
    activate OrderService
    OrderService->>DB: BEGIN TRANSACTION
    OrderService->>DB: INSERT INTO orders
    OrderService->>DB: INSERT INTO outbox (event: order.created)
    OrderService->>DB: COMMIT
    OrderService-->>API: 201 Created
    deactivate OrderService

    loop Every X ms / Logical Decoding
        OutboxRelay->>DB: SELECT * FROM outbox WHERE status = 'pending'
        DB-->>OutboxRelay: [order.created event]
        activate OutboxRelay
        OutboxRelay->>MessageBroker: Publish(order.created)
        MessageBroker-->>OutboxRelay: ACK
        OutboxRelay->>DB: UPDATE outbox SET status = 'processed'
        deactivate OutboxRelay
    end
```

---

## 6. Паттерн потребителя (Consumer Pattern)

Потребители (Consumers) подписываются на типы событий. Основные потребители платформы:

*   **Automation Engine**: Подписывается на *все* события для инициации пользовательских рабочих процессов (Workflows).
*   **Webhook Service**: Слушает события, на которые настроены Webhooks, и рассылает их на внешние URL.
*   **Notification Service**: Генерирует in-app, email и push-уведомления для пользователей.
*   **Analytics Service**: Обновляет денормализованные счетчики, OLAP кубы или переносит данные в Data Warehouse.
*   **Search Service**: Обновляет индексы полнотекстового поиска (Elasticsearch / Typesense).

---

## 7. Надежность и обработка ошибок (Reliability)

Платформа гарантирует **At-least-once delivery** (доставка как минимум один раз).

*   **Идемпотентность**: Поскольку возможна повторная доставка события, все обработчики (Consumers) обязаны быть идемпотентными. Это достигается за счет использования `id` события как ключа идемпотентности (idempotency key).
*   **Retry Policy**: В случае временных сбоев (например, недоступно внешнее API в Webhook-сервисе) применяется стратегия экспоненциальной задержки: повторы через `1s`, `5s`, `30s`, `5min`, `30min`.
*   **Dead Letter Queue (DLQ)**: Если событие не удается обработать после максимального количества попыток, оно перемещается в таблицу `dead_letter_queue` для ручного разбора.

### Обработка "Мертвых писем" (Dead letter handling)
*   Все неудачные события доступны в панели администратора (Admin UI).

---

## 8. Дополнительные модули (Расширения фазы 2)
Для новых подсистем применяются аналогичные паттерны событий.

### Banking & Reconciliation (Domain `bank`)
*   `bank.transaction.imported`
*   `bank.allocation.matched`
*   `bank.card.transaction.detected`

### Tax Engine (Domain `tax`)
*   `tax.period.closed`
*   `tax.register.recalculated`
*   `tax.snapshot.exported`

### Attendance & Access (Domain `attendance`)
*   `attendance.clock.in`
*   `attendance.clock.out`
*   `attendance.terminal.offline`
*   В UI можно посмотреть причину ошибки (Exception stack trace), внести исправления в данные или код, и нажать кнопку "Replay" (Повторить).
*   Настроены автоматические алерты при превышении порога накопления сообщений в DLQ.

---

## 8. Версионирование событий (Event Versioning)

Модель данных эволюционирует, поэтому события версионируются через поле `version`.

*   **Обратно совместимые изменения** (например, добавление новых опциональных полей) не меняют версию типа события.
*   **Несовместимые (Breaking) изменения** (удаление поля, изменение типа данных) требуют создания новой версии события (например, `order.created.v2`).
*   Для старых систем поддерживаются **Upcasters** — специальные функции, трансформирующие событие из v1 в v2 на лету при чтении из базы.

---

## 9. Журнал событий (Event Log)

В дополнение к маршрутизации, все события архивируются.
*   **Хранилище**: Таблица `event_log` выступает как Append-only хранилище.
*   **Партиционирование**: Для обеспечения высокой производительности на больших объемах данных таблица секционируется (partitioned) по ключу `tenant_id` + `month`.
*   **Применение**: 
    1. Журнал аудита для пользователей ("Кто удалил сделку?").
    2. Отладка и расследование инцидентов.
    3. Event Replay: возможность "перепроиграть" события для восстановления состояния или построения новой проекции (Read Model).
