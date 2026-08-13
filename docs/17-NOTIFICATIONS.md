# Notification Service

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Подсистема Notification Service отвечает за маршрутизацию, генерацию и доставку системных и пользовательских уведомлений по множеству каналов связи.

## 1. Сущность Notification

Описывает отдельное уведомление, предназначенное для пользователя.

**Схема данных:**
- `id` (ULID): Уникальный идентификатор уведомления.
- `tenant_id` (UUID): Идентификатор тенанта.
- `user_id` (UUID): Идентификатор получателя.
- `type` (String): Тип уведомления (например, `crm.lead_assigned`).
- `title` (String): Заголовок уведомления.
- `body` (String): Текст или HTML-содержимое.
- `data` (JSONB): Контекстные данные для навигации или рендеринга (например, `{"deal_id": "123"}`).
- `channel` (Enum): `in_app`, `email`, `sms`, `push`, `telegram`, `webhook`.
- `status` (Enum): `pending`, `sent`, `delivered`, `read`, `failed`.
- `created_at` (Timestamp): Время создания.
- `read_at` (Timestamp): Время прочтения (для in_app/email-трекинга).
- `expires_at` (Timestamp): Время, после которого уведомление неактуально.

## 2. Типы уведомлений (по модулям)

- **System:** `security_alert`, `maintenance_notice`, `quota_warning`
- **CRM:** `lead_assigned`, `deal_stage_changed`, `task_overdue`
- **Commerce:** `new_order`, `order_status_changed`, `payment_received`
- **Inventory:** `stock_level_low`, `inventory_count_required`
- **Finance:** `invoice_overdue`, `payment_received`, `budget_exceeded`
- **Tasks:** `task_assigned`, `task_overdue`, `mentioned_in_comment`
- **Automation:** `workflow_failed`
- **Integration:** `sync_error`

## 3. Поддерживаемые каналы (Channels)

- **In-App:** Realtime уведомления в интерфейсе через WebSocket (или SSE), центр уведомлений (колокольчик).
- **Email:** Отправка HTML-писем через SMTP или внешние API (SendGrid, Mailgun, AWS SES).
- **SMS:** Шлюзы для отправки коротких текстовых сообщений (Twilio, локальные провайдерры).
- **Push:** Web Push API (для PWA) и мобильные push-уведомления (APNs, FCM для будущих нативных приложений).
- **Telegram:** Интеграция с Telegram Bot API, настройка связи чата и профиля пользователя.
- **Webhook:** HTTP POST запросы на настроенные URL для системных интеграций.

## 4. Пользовательские настройки (Preferences)

Настройки хранятся на уровне пользователя (`user_notification_preferences`):
- Каналы по умолчанию для каждого типа уведомлений (включить/отключить email для задач).
- **Quiet hours:** Расписание "Не беспокоить" (сообщения задерживаются до окончания окна).
- **Frequency:** `immediate` (моментально), `hourly_digest` (сводка раз в час), `daily_digest` (сводка раз в день).
- **Format:** HTML или Plain text для email.
- **Language:** Предпочтительный язык для локализации контента.

## 5. Шаблонизация (Templates)

Генерация контента происходит на основе шаблонов (Jinja2-совместимый синтаксис):
- Раздельные шаблоны для Email (HTML), SMS (Text), Telegram (Markdown).
- Поддержка Placeholders: `{{user.name}}`, `{{order.number}}`, `{{deal.title}}`.
- Возможность кастомизации шаблонов администраторами тенанта (Tenant-customizable templates).

## 6. Пакетная обработка (Batching & Grouping)

Система поддерживает аггрегацию:
- **Группировка:** Если поступает несколько уведомлений одного типа (например, 5 новых заказов), они сворачиваются в одно: "У вас 5 новых заказов".
- **Digests (Сводки):** Накопление уведомлений в очереди и отправка единого письма раз в N часов на основе предпочтений пользователя (Configurable grouping window).

## 7. Приоритеты (Priority Levels)

- `critical`: Немедленная доставка по всем доступным каналам в обход "Quiet hours" (напр., нарушение безопасности).
- `high`: Немедленная доставка по приоритетным каналам.
- `normal`: Стандартное поведение согласно предпочтениям.
- `low`: Отправка только в составе Digest.

## 8. Архитектура доставки (Delivery & Retries)

```mermaid
graph TD
    A[Business Logic] -->|Emits Event| B(Event Bus / Message Queue)
    B --> C[Notification Router]
    C -->|Check Preferences| D[User Preferences DB]
    C -->|Fetch Template| E[Template Engine]
    E --> F{Priority & Batching}
    
    F -->|Immediate| G[Channel Queue]
    F -->|Digest| H[Digest Queue / Delay]
    
    G --> I_InApp[WebSocket Emitter]
    G --> I_Email[Email Worker]
    G --> I_SMS[SMS Worker]
    
    I_Email -->|Retry on 5xx| G
    I_Email -->|Perm Fail| J[Dead Letter Queue]
```

```mermaid
sequenceDiagram
    participant Worker as Channel Worker
    participant Provider as External API (e.g. SendGrid)
    participant DB as DB (Log)
    
    Worker->>Provider: Send message
    alt Success
        Provider-->>Worker: 200 OK
        Worker->>DB: Update status = delivered
    else Temporary Failure
        Provider-->>Worker: 503 / 429
        Worker->>Worker: Exponential Backoff (max 3 attempts)
    else Permanent Failure
        Provider-->>Worker: 400 / 401
        Worker->>DB: Update status = failed
        Worker->>Worker: Send to Dead Letter Queue
    end
```
