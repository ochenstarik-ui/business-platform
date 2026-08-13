# Архитектура Интеграций (Integration Platform)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## Философия Интеграций

В Business Platform интеграции рассматриваются как **граждане первого класса** (first-class citizens), а не как побочные скрипты или "костыли". Интеграционная платформа (Integration Layer) отделена от ядра бизнес-логики. Это позволяет масштабировать экосистему подключений, не усложняя основной код платформы.

## Типы Интеграций

Платформа поддерживает следующие паттерны обмена данными:

- **Outbound (Исходящие):** Business Platform отправляет данные во внешнюю систему (например, отправка заказа в логистическую компанию).
- **Inbound (Входящие):** Внешняя система отправляет данные в Business Platform (например, получение уведомления об оплате от платежного шлюза).
- **Bidirectional (Двунаправленные):** Синхронизация данных в обоих направлениях (например, синхронизация остатков и каталога с 1С).
- **One-time (Разовые):** Разовый импорт или экспорт данных (миграция).

## Архитектура Коннектора (Connector Architecture)

Коннектор — это изолированный модуль, реализующий взаимодействие с конкретной внешней системой.

**Интерфейс `BaseConnector`:**
Все коннекторы реализуют единый интерфейс:
- `connect()` — инициализация подключения, проверка доступов.
- `disconnect()` — отзыв токенов, закрытие сессии.
- `test()` — проверка жизнеспособности (healthcheck).
- `sync()` — запуск процесса синхронизации.
- `webhook_receive()` — обработка входящего вебхука от внешней системы.

**ConnectorManifest:**
Каждый коннектор имеет манифест, описывающий его возможности:
- `id`, `name`, `version`
- `auth_type`: Требуемый тип аутентификации (API Key, OAuth2, Basic Auth, Custom).
- `scopes`: Требуемые разрешения в Business Platform.
- `event_mappings`: Какие системные события триггерят работу коннектора.
- `field_mappings`: Поддерживаемые поля для маппинга.

**Хранение учетных данных:**
Токены и пароли от внешних систем хранятся в PostgreSQL в зашифрованном виде (AES-256-GCM). Они **никогда** не возвращаются в ответах API (даже администраторам) и расшифровываются только в момент выполнения запроса сервером.

## Механизм Синхронизации (Sync Engine)

Движок синхронизации отвечает за надежную передачу данных.

- **SyncState:** Для каждого подключенного коннектора в рамках тенанта хранится состояние (`last_synced_at`, `cursor` для пагинации, текущий `status`).
- **Расписания (Scheduled sync):** Коннекторы могут настраиваться на периодический опрос (polling) с заданными интервалами (каждые 15 минут, раз в час и т.д.).
- **Real-time:** Предпочтительный метод. Синхронизация запускается моментально по факту получения вебхука от внешней системы или события внутри платформы.
- **Разрешение конфликтов (Conflict resolution):** При двунаправленной синхронизации возможны конфликты (данные изменены с обеих сторон). Поддерживаются стратегии:
  - `last_write_wins` (побеждает последняя запись — по умолчанию).
  - `manual_review` (остановка синхронизации записи, ожидание решения пользователя).
  - Настраиваемые бизнес-правила (custom rules).

## Маппинг Полей (Field Mapping)

Данные во внешних системах часто имеют структуру, отличную от Business Platform.
- **UI Маппинга:** Предоставляется визуальный интерфейс для связывания полей (например, `CRM.Contact.phone` -> `Mailchimp.Member.merge_fields.PHONE`).
- **Трансформации:** Поддержка функций преобразования данных "на лету": `trim`, `uppercase`, `map_value` (словарь значений), `parse_date`.
- **Default values:** Установка значений по умолчанию, если поле пустое.
- **Валидация:** Проверка обязательных полей внешней системы до начала отправки (предотвращает ошибки API).

## Категории Интеграций и Планируемые Коннекторы

| Категория | Целевые системы (план) |
|---|---|
| **Payment gateways** | Stripe, PayPal, локальные эквайринги (T-Bank, Sber, YooKassa) |
| **Accounting / ERP** | 1C (через специальный слой интеграции), МойСклад, Cloud accounting |
| **Telephony** | Mango Office, Zadarma, интеграции с виртуальными АТС |
| **Messengers** | Telegram Bot, WhatsApp Business API, VK |
| **Email** | SMTP, SendGrid, Mailgun |
| **SMS** | Различные SMS шлюзы |
| **Delivery / Logistics** | СДЭК, Почта России, DHL, локальные курьерские службы |
| **Maps** | Yandex Maps, Google Maps |
| **Analytics** | Google Analytics, Yandex Metrika |
| **Marketplaces** | Ozon, Wildberries, Avito |
| **Fiscal** | Онлайн-кассы, Атол, Эвотор, фискальные регистраторы |

## Обработка Ошибок (Error Handling)

- Ошибки логируются в разрезе конкретной операции синхронизации.
- **Retry Mechanism:** При временных сбоях (сетевые ошибки, 503) применяется паттерн retry с экспоненциальной задержкой (exponential backoff).
- **Dead Letter:** При постоянных ошибках (например, 400 Bad Request, неверный маппинг) запись помечается как failed и отправляется в Dead Letter Queue для ручного разбора.
- Администраторам рассылаются уведомления при серии повторяющихся ошибок интеграции.

## Управление Лимитами (Rate Limit Handling)

- Движок уважает лимиты внешних сервисов (External service rate limits).
- Запросы помещаются в очередь (Request queuing) и проходят через throttling.
- Поддерживается параллельная синхронизация (Parallel sync) с настройкой лимитов конкурентности для максимальной пропускной способности без блокировок.

## Логирование Интеграций

- Ведется гранулярный лог: на каждую интеграцию, на каждый запуск синхронизации.
- Метрики: статус, `records_processed` (обработано записей), количество ошибок, длительность (`duration`).
- Интерфейс администратора позволяет просматривать детали ошибки вместе с сырым (raw) запросом и ответом внешней системы для глубокой отладки.

## Маркетплейс Интеграций

- **Third-party developers:** Архитектура позволяет сторонним разработчикам создавать собственные коннекторы.
- Предоставляется **Connector SDK**.
- Процесс публикации: submit, ревью безопасности и кода, публикация.
- Установка коннекторов пользователями осуществляется прямо из интерфейса Marketplace внутри платформы.

## Архитектура Интеграций (Mermaid)

```mermaid
graph TD
    subgraph "Business Platform Core"
        EventBus[Event Bus]
        DB[(PostgreSQL)]
        Entities[Business Entities: Order, Customer...]
    end
    
    subgraph "Integration Platform Layer"
        SyncEngine[Sync Engine & Queues]
        Mapping[Field Mapping & Transformation]
        CredentialStore[Encrypted Credential Store]
        
        ConnManager[Connector Manager]
        
        subgraph "Connectors"
            1C[1C Connector]
            Stripe[Stripe Connector]
            Tg[Telegram Connector]
            Custom[Third-party Connector]
        end
    end
    
    EventBus --> SyncEngine
    SyncEngine <--> Mapping
    SyncEngine --> ConnManager
    ConnManager --> 1C
    ConnManager --> Stripe
    ConnManager --> Tg
    ConnManager --> Custom
    
    1C --> Ext1C[External: 1C Enterprise]
    Stripe --> ExtStripe[External: Stripe API]
    Tg --> ExtTg[External: Telegram API]
    
    ExtStripe -- Webhooks --> SyncEngine
    
    CredentialStore -.-> ConnManager
```

## Поток Синхронизации (Sync Flow)

```mermaid
sequenceDiagram
    participant BP as BP Event Bus
    participant SE as Sync Engine
    participant Map as Mapping Service
    participant Conn as Connector
    participant Ext as External System
    
    BP->>SE: Event: order.created (Order #123)
    SE->>SE: Check active connectors for event
    SE->>Map: Transform Order #123 to Ext format
    Map-->>SE: Mapped Data Payload
    SE->>Conn: Execute sync(Mapped Data)
    Conn->>Ext: POST /api/external/orders
    
    alt Success
        Ext-->>Conn: 201 Created (Ext ID: 999)
        Conn-->>SE: Success (Ext ID: 999)
        SE->>BP: Update SyncState (cursor, status)
    else Rate Limit
        Ext-->>Conn: 429 Too Many Requests (Retry-After: 60)
        Conn-->>SE: Error: Rate Limit
        SE->>SE: Re-queue with 60s delay
    else Validation Error
        Ext-->>Conn: 400 Bad Request
        Conn-->>SE: Permanent Error
        SE->>SE: Move to Dead Letter Queue
        SE->>BP: Alert Administrator
    end
```
