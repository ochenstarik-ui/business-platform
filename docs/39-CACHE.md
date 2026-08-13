# Архитектура кэширования (Caching Architecture)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

В данном документе описывается стратегия и архитектура кэширования для Business Platform. Правильное кэширование критично для обеспечения высокой производительности, масштабируемости и снижения нагрузки на основную базу данных (PostgreSQL).

## 1. Технологический стек

- **Основная технология:** Redis 7
  - **Обоснование:** Redis является проверенным (battle-tested) решением в индустрии, которое уже используется в нашей платформе для очередей задач (BullMQ) и управления сессиями. Это позволяет избежать зоопарка технологий и переиспользовать существующую инфраструктуру.
- **Альтернатива (для небольших on-premise инсталляций):** Valkey (Open Source форк, полностью совместимый с Redis API).

## 2. Уровни кэширования (Caching Layers)

Платформа Business Platform использует многоуровневый подход к кэшированию:

1. **Application Cache (Кэш уровня приложения):** Самый частый вид кэширования. Использует Redis с настроенными TTL для хранения объектов, настроек и результатов вычислений.
2. **HTTP Cache:** Использование заголовков `Cache-Control`, `ETag`, а также кэширование на уровне CDN (Cloudflare) для статических ресурсов и публичных API.
3. **Database Query Cache:** Применяется с осторожностью и только для тяжелых агрегаций. Мы не кэшируем каждый SELECT-запрос (во избежание проблем с инвалидацией и stale data), а кэшируем только результаты ресурсоемких аналитических запросов.
4. **Full Page Cache:** Применяется для публичных страниц CMS, обеспечивая мгновенную отдачу HTML-контента без рендеринга на стороне сервера.

```mermaid
graph TD
    Client[Client / Browser] -->|HTTP Request| CDN[CDN / Cloudflare]
    CDN -->|Cache Miss| LB[Load Balancer]
    LB --> API[API Server / Node.js]
    
    API -->|1. App Cache| Redis[(Redis 7)]
    API -->|2. Full Page Cache| Redis
    API -->|3. Query Cache| Redis
    API -->|DB Query| DB[(PostgreSQL)]
    
    subgraph Business Platform
    LB
    API
    Redis
    DB
    end
```

## 3. Что подлежит кэшированию

В Redis кэшируются следующие типы данных:

| Тип данных | TTL | Стратегия инвалидации / Обновления |
| :--- | :--- | :--- |
| **User Sessions** (данные сессии) | 30 дней | Продление при активности (Sliding window), удаление при logout |
| **JWT Refresh Tokens** | До истечения | Allowlist / Blocklist при отзыве доступа |
| **Permission Sets** (права пользователя) | 5 минут | Инвалидация при изменении роли или прав пользователя |
| **Organization/Tenant Settings** | 1 час | Инвалидация при редактировании настроек тенанта |
| **Feature Flags** (флаги функций) | 5 минут | По времени или принудительно через админ-панель |
| **Exchange Rates** (курсы валют) | 1 час | Фоновое обновление по Cron |
| **Product Catalog** | 10 минут | Event-based инвалидация (при `product.updated`) |
| **CMS Pages** (полный HTML) | До обновления | Event-based (при публикации страницы) |
| **Analytics Aggregates** | 1 час | Пересчет по расписанию |
| **Rate Limiting Counters** | Скользящее окно | Автоматическое истечение ключей (Redis EXPIRE) |
| **Distributed Locks** | Таймаут операции + буфер | Снятие блокировки после завершения операции |
| **Queue Data** (BullMQ) | Зависит от очереди | Управляется BullMQ |
| **Search Suggestions** | 1 час | Обновляется фоновым job'ом |
| **Page Builder Session** | Пока активна | Сохранение промежуточного состояния |

## 4. Конвенция ключей кэширования

Все ключи в Redis должны следовать строгому паттерну для изоляции тенантов и модулей:

`{tenant_id}:{module}:{entity}:{id}:{variant}`

*Примеры:*
- `org_123:auth:session:user_456:web`
- `org_123:catalog:product:prod_789:ru`
- `global:system:exchange_rates:usd_eur:`

## 5. Стратегии инвалидации (Cache Invalidation)

1. **TTL-based (Time-to-Live):** Самый простой метод. Данные живут заданное время и автоматически удаляются. Подходит для часто меняющихся или некритичных к задержкам данных (например, Exchange Rates).
2. **Event-based:** Инвалидация, управляемая доменными событиями. При изменении сущности (например, `product.updated`), обработчик события отправляет команду на удаление связанного кэша.
3. **Tag-based:** Объект кэшируется с определенными тегами (например, `tenant:123`, `category:456`). Позволяет инвалидировать сразу группу связанных записей (поддерживается через Redis Sets).
4. **Pattern-based (DEL/UNLINK по маске):** Использование команды `SCAN` с последующим `UNLINK`. Применяется крайне редко и с осторожностью, так как блокирует потоки в Redis. Никогда не использовать команду `KEYS *`.

```mermaid
sequenceDiagram
    participant User
    participant API
    participant DB as PostgreSQL
    participant Redis
    participant EventBus as Domain Events

    User->>API: PUT /api/v1/products/123
    API->>DB: Update Product
    DB-->>API: Success
    API->>EventBus: Emit 'product.updated'
    API-->>User: 200 OK
    
    EventBus->>API: Handle 'product.updated'
    API->>Redis: UNLINK org_1:catalog:product:123
    Redis-->>API: 1 (Deleted)
```

## 6. Управление сессиями (Session Management)

- **Session Store:** Redis.
- **Session Data:** Хранит `user_id`, `tenant_id`, `permissions_hash`, `device_info`.
- **Session Expiry:** Используется Sliding Window. Сессия действительна 30 дней, TTL обновляется при каждом активном использовании.
- **Force Logout:** Осуществляется путем удаления соответствующего session key из Redis (например, при смене пароля или блокировке).
- **Concurrent Sessions:** Платформа поддерживает одновременные сессии с разных устройств. Для каждого устройства создается уникальный ключ сессии.

## 7. Rate Limiting (Ограничение скорости)

Для защиты API используются алгоритмы ограничения запросов, реализованные поверх Redis (ioredis + custom middleware):
- **Fixed Window Counter:** Для простых лимитов (например, 100 запросов в минуту).
- **Sliding Window Log:** Для точных ограничений критических эндпоинтов (например, API логина, генерация токенов).
- **Token Bucket:** Применяется для балансировки нагрузки на интеграционные (External) API.

## 8. Распределенные блокировки (Distributed Locks)

Для обеспечения идемпотентности операций (например, при обработке платежей, резервировании остатков на складе) используется паттерн **Redlock**.
- **Библиотека:** `redlock` (Node.js).
- **TTL блокировки:** Устанавливается как ожидаемое время выполнения операции + запасной буфер (например, 5-10 секунд).
- **Снятие:** Приложение обязано освободить блокировку в блоке `finally` после завершения транзакции.
