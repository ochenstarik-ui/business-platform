# Архитектура API

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## Философия API

Разработка Business Platform строится по принципу **API-first**. Это означает, что API не является побочным продуктом платформы, а выступает её основным интерфейсом. Любая функциональность, доступная через пользовательский интерфейс (UI), должна быть на 100% доступна через API. Это гарантирует, что система полностью расширяема, интегрируема и может управляться программно.

### Выбор архитектурного стиля

Основным архитектурным стилем для Business Platform выбран **REST API**. 

**Обоснование REST:**
- Универсальность и широкая поддержка инструментами (Postman, Swagger, различные генераторы SDK).
- Понятные и устоявшиеся паттерны проектирования.
- Отличная совместимость со стандартным HTTP-кэшированием.
- Простота реализации rate limiting (ограничения частоты запросов) на уровне шлюза.
- Легкость интеграции для сторонних разработчиков.

**Позиция по GraphQL:**
- GraphQL рассматривается как опциональный вторичный слой для сложных аналитических запросов и агрегации данных для UI.
- На текущем этапе (Фаза 1) реализуется чистый REST API. Мост на базе GraphQL (GraphQL bridge) будет добавлен в будущих версиях при возникновении острой необходимости в сложной выборке связанных сущностей одним запросом.

## Структура URL и Версионирование

**Базовый URL:** `/api/v1/{resource}`

Этот префикс является каноническим для всей документации и для `api/openapi.yaml`. Сокращённая запись вида `/v1/orders` в текстах означает тот же путь `/api/v1/orders`.

**Стратегия версионирования:**
- **URL версионирование:** Мажорная версия указывается прямо в URL (`/api/v1/`, `/api/v2/`). Мы избегаем версионирования через заголовки, так как URL-версионирование проще в маршрутизации и отладке.
- **Политика поддержки:** Платформа гарантирует одновременную поддержку минимум 2 последних мажорных версий API.
- **Вывод из эксплуатации (Deprecation):** При устаревании эндпоинта или версии API, платформа использует стандартные HTTP-заголовки `Deprecation` (указывает на факт устаревания) и `Sunset` (дата полного отключения).
- **Changelog:** Для каждой версии ведется подробный журнал изменений (Changelog), отражающий все добавления и обратно-несовместимые изменения.

## Аутентификация

API поддерживает несколько механизмов аутентификации в зависимости от контекста вызова:

1. **Bearer Token (JWT):** Используется для сессий пользователей в UI платформы (SPA). Токены имеют короткий срок жизни с механизмом refresh-токенов.
2. **Personal Access Token (PAT):** Долгоживущие токены для автоматизации от имени конкретного пользователя. Выпускаются в настройках профиля.
3. **OAuth2 Authorization Code:** Стандартный флоу для сторонних приложений, запрашивающих доступ к данным пользователя.
4. **API Key:** Простые ключи для интеграций (например, server-to-server скрипты). Ключи строго привязаны к тенанту, имеют ограниченные scope (области видимости) и могут иметь индивидуальные лимиты (rate limits).

## Стандартные форматы Request/Response

Все запросы и ответы используют `Content-Type: application/json`.
API использует строгую оболочку (envelope) для стандартизации ответов.

**Стандартный успешный ответ (Single Resource):**
```json
{
  "data": {
    "id": "01J8XG5Q3K7M2N4P6R8T0V2W4Y",
    "status": "confirmed",
    "total_amount": 500000,
    "currency_code": "RUB"
  },
  "meta": { 
    "request_id": "req_987xyz", 
    "took_ms": 12 
  },
  "errors": null
}
```

**Ответ со списком (List Response):**
```json
{
  "data": [
    { "id": "01J8XG5Q3K7M2N4P6R8T0V2W4Y", "status": "confirmed" },
    { "id": "01J8XG7B1D9F3H5K7M9P1R3T5V", "status": "completed" }
  ],
  "meta": {
    "total": 1250,
    "page": 1,
    "per_page": 25,
    "total_pages": 50,
    "request_id": "req_654uvw"
  }
}
```

**Формат ошибок:**
```json
{
  "errors": [{
    "code": "VALIDATION_ERROR",
    "message": "Поле 'email' должно быть валидным email",
    "field": "email",
    "details": {
      "provided_value": "invalid-email"
    }
  }],
  "meta": {
    "request_id": "req_432rst"
  }
}
```

## Представление денег в API

Денежные величины передаются **парой полей** и никогда не как дробное число:

- `*_amount` — целое число в минимальных единицах валюты (`BIGINT`, например `500000` = 5000,00 ₽);
- `currency_code` — код ISO 4217 (`RUB`, `USD`).

Значения с плавающей точкой (`5000.00`) в запросах и ответах запрещены: они теряют точность при сериализации в JSON и расходятся с моделью хранения (`07-DATABASE-ARCHITECTURE.md`, §2.5). Форматирование для отображения — задача клиента.

## HTTP Статусы (Status Codes)

Платформа использует стандартизированный набор HTTP кодов:

- `200 OK` - Успешный запрос (GET, PUT, PATCH).
- `201 Created` - Ресурс успешно создан (POST).
- `204 No Content` - Успешное выполнение, нет тела ответа (DELETE).
- `400 Bad Request` - Ошибка валидации или неверный формат запроса.
- `401 Unauthorized` - Отсутствует или недействителен токен аутентификации.
- `403 Forbidden` - Аутентификация успешна, но не хватает прав (permissions/scopes) на выполнение действия.
- `404 Not Found` - Ресурс или эндпоинт не найден.
- `409 Conflict` - Конфликт состояния ресурса (например, нарушение уникальности).
- `422 Unprocessable Entity` - Бизнес-логика не позволяет выполнить операцию (например, перевод отмененного заказа в статус "оплачен").
- `429 Too Many Requests` - Превышен лимит запросов (Rate Limiting).
- `500 Internal Server Error` - Непредвиденная ошибка сервера.
- `503 Service Unavailable` - Сервис временно недоступен (обслуживание или перегрузка).

## Работа с коллекциями (Querying)

**Фильтрация (Filtering):**
Используется синтаксис query-параметров. Для операторов, отличных от точного совпадения, применяются суффиксы.
`GET /api/v1/orders?status=paid&customer_id=xxx&created_at_gte=2024-01-01`

**Сортировка (Sorting):**
Параметр `sort`. Поля разделяются запятыми, направление указывается через двоеточие.
`GET /api/v1/orders?sort=created_at:desc,total:asc`

**Пагинация (Pagination):**
- **Cursor-based** (рекомендуемый для больших наборов данных): `GET /api/v1/orders?limit=25&cursor=abc123xyz`
- **Offset-based** (для UI таблиц): `GET /api/v1/orders?page=2&per_page=25`

**Выборка полей (Field selection):**
Снижение размера ответа за счет указания конкретных полей.
`GET /api/v1/orders?fields=id,status,total,customer_id`

**Связанные сущности (Expansion / Includes):**
Загрузка связанных сущностей в одном запросе.
`GET /api/v1/orders?include=customer,lines,payments`

## Rate Limiting (Ограничение запросов)

Платформа защищена от перегрузок и злоупотреблений с помощью механизма rate limiting:
- Возвращаются стандартные заголовки: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`.
- При превышении лимита возвращается `429 Too Many Requests` с заголовком `Retry-After`.
- Лимиты зависят от тарифного плана (Plan/Tier) тенанта.
- Для "тяжелых" операций (например, массовый экспорт или генерация отчетов) могут применяться индивидуальные, более строгие endpoint-specific лимиты.

## Идемпотентность (Idempotency)

Для предотвращения случайного дублирования данных (например, двойного списания средств или создания заказа) API поддерживает идемпотентность для всех `POST` запросов:
- Клиент передает уникальный заголовок `Idempotency-Key` (рекомендуется UUIDv4).
- Сервер кэширует успешный ответ на 24 часа.
- При повторном запросе с тем же ключом в течение 24 часов, сервер возвращает кэшированный ответ без повторного выполнения бизнес-логики.

## Вебхуки (Webhooks)

Платформа поддерживает push-модель уведомлений через Webhooks:
- Регистрация URL-адресов вебхуков (Webhook Endpoints) для определенных типов событий (например, `order.created`, `customer.updated`).
- **Безопасность:** Полезная нагрузка (payload) подписывается с использованием HMAC-SHA256. Клиент может проверить валидность, используя заголовок `X-Signature` и свой секретный ключ.
- **Надежность:** При неудачной доставке (ответ не 2xx) система применяет алгоритм retry with exponential backoff.
- **Журналирование:** Все попытки доставки вебхуков логируются.
- Доступен тестовый эндпоинт для отладки вебхуков разработчиками интеграций.

## API Scopes (Области видимости)

Для OAuth2 и PAT токенов применяется строгая гранулярная модель доступов (scopes):
- `crm:read`, `crm:write`
- `orders:read`, `orders:write`
- `products:read`, `products:write`
- `inventory:read`, `inventory:write`
- `finance:read`, `finance:write`
- `users:read`, `users:write`
- `settings:read`, `settings:write`
- `webhooks:manage`
Каждый модуль платформы регистрирует собственный набор scopes в момент загрузки.

## Документация и SDK

- **Спецификация:** Платформа автоматически генерирует спецификацию в формате OpenAPI 3.1 на основе кода и аннотаций маршрутов.
- **Swagger UI:** Доступен разработчикам по адресу `/api/docs`.
- **Postman:** Доступна официальная, регулярно обновляемая Postman Collection.
- **SDK:** Официальные клиенты для API генерируются на базе OpenAPI спецификации:
  - TypeScript/JavaScript SDK (для фронтенда и Node.js)
  - PHP SDK (специально для разработчиков сторонних плагинов и CMS интеграций)
  - Python SDK (для аналитики и скриптов)

## Логирование API

- Логируются 100% запросов к API.
- Сохраняемые данные: timestamp, HTTP method, path, status code, время выполнения (duration), идентификатор тенанта (tenant_id), пользователь или API Client.
- Чувствительные данные (пароли, токены) маскируются на уровне логгера.
- Логи доступны администраторам через панель управления для траблшутинга.
- Журналы можно искать, фильтровать и экспортировать.
- Срок хранения (retention policy): 90 дней.

## Архитектура API слоя (Mermaid)

```mermaid
graph TD
    Client[API Clients / SPA / Mobile] --> LB[Load Balancer]
    LB --> WAF[WAF / API Gateway]
    
    subgraph "API Gateway Layer"
        WAF --> RL[Rate Limiter]
        RL --> Auth[Auth & Scope Validator]
    end
    
    Auth --> BP[Business Platform Monolith Node.js]
    
    subgraph "Business Platform Application"
        BP --> Router[Router / Dispatcher]
        Router --> Middleware[Global Middleware: Logging, Idempotency]
        Middleware --> Validator[Schema Validator]
        
        Validator --> ModCRM[CRM Module Routes]
        Validator --> ModOrders[Orders Module Routes]
        Validator --> ModInventory[Inventory Module Routes]
    end
    
    ModCRM --> DB[(PostgreSQL)]
    ModOrders --> DB
    ModInventory --> DB
    
    ModOrders -.-> EventBus[Event Bus]
    EventBus --> WebhookWorker[Webhook Delivery Worker]
    WebhookWorker --> Ext[External Systems]
```

## Основные API Эндпоинты по модулям

| Модуль | Ресурс | Эндпоинты (CRUD и специфика) |
|---|---|---|
| **Core** | `/users` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `GET /me` |
| **Core** | `/roles` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id` |
| **CRM** | `/contacts` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id` |
| **CRM** | `/companies` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id` |
| **CRM** | `/deals` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/transition` |
| **CRM** | `/leads` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/convert` |
| **Orders** | `/orders` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id`, `POST /:id/confirm`, `POST /:id/cancel` |
| **Products** | `/products` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id` |
| **Products** | `/categories` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id` |
| **Inventory** | `/warehouses` | `GET /`, `POST /`, `GET /:id`, `PATCH /:id` |
| **Inventory** | `/stock-ledger` | `GET /` |
| **Inventory** | `/goods-receipts` | `GET /`, `POST /`, `GET /:id` |
| **Inventory** | `/shipments` | `GET /`, `POST /`, `GET /:id` |
| **Finance** | `/payments` | `GET /`, `POST /`, `GET /:id`, `POST /:id/refund` |
| **Finance** | `/invoices` | `GET /`, `POST /`, `GET /:id`, `POST /:id/send` |
| **Integrations**| `/webhooks` | `GET /`, `POST /`, `GET /:id`, `DELETE /:id` |
| **Integrations**| `/api-keys` | `GET /`, `POST /`, `DELETE /:id` |

Ресурса `/customers` не существует: сторона заказа адресуется через CRM `/contacts` и `/companies` (`06-SOURCE-OF-TRUTH.md`).

*(Таблица является ознакомительной. Нормативный контракт Pilot 1 — `api/openapi.yaml`; ресурсы `/leads` и `/invoices` в Pilot 1 не входят.)*

## Metadata API

Metadata API предоставляет описание схемы сущностей и автоматически доступна для всех сущностей, включая кастомные.

### Endpoints

#### GET /api/v1/meta/entities
Возвращает список всех сущностей тенанта (системных и кастомных).

```json
{
  "data": [
    {
      "technical_name": "customer",
      "display_name": "Клиент",
      "is_system": true,
      "schema_version": 14,
      "field_count": 23,
      "custom_field_count": 5
    },
    {
      "technical_name": "vehicle",
      "display_name": "Автомобиль",
      "is_system": false,
      "schema_version": 2
    }
  ]
}
```

#### GET /api/v1/meta/entities/{entity}/fields
Полное описание всех полей сущности с типами, validation, permissions.

Возвращает только поля, доступные текущему пользователю согласно field-level permissions.

```json
{
  "entity": "customer",
  "schema_version": 14,
  "fields": [
    {
      "key": "full_name",
      "type": "text",
      "label": "ФИО",
      "system_mode": "REQUIRED_SYSTEM",
      "required": true,
      "searchable": true,
      "filterable": true,
      "sortable": true
    },
    {
      "key": "custom_vip_level",
      "type": "select",
      "label": "VIP уровень",
      "system_mode": "CUSTOM",
      "required": false,
      "options": [
        { "key": "bronze", "label": "Бронза", "color": "#cd7f32" },
        { "key": "silver", "label": "Серебро", "color": "#c0c0c0" },
        { "key": "gold", "label": "Золото", "color": "#ffd700" }
      ]
    }
  ]
}
```

#### GET /api/v1/meta/entities/{entity}/views
Доступные saved views для сущности.

#### GET /api/v1/meta/entities/{entity}/layouts
Конфигурация карточки и форм.

#### POST /api/v1/meta/entities (Admin only)
Создать новую кастомную сущность.

#### POST /api/v1/meta/entities/{entity}/fields (Admin only)
Добавить поле к сущности. Автоматически включается в API ответы.

### Автоматические Endpoints для Custom Entities

При создании кастомной сущности `vehicle` автоматически появляются:

```
GET    /api/v1/vehicles          — список
POST   /api/v1/vehicles          — создать
GET    /api/v1/vehicles/{id}     — получить
PUT    /api/v1/vehicles/{id}     — обновить
DELETE /api/v1/vehicles/{id}     — удалить
```

Ответ включает все active поля (system + custom) с учётом field-level permissions запрашивающего пользователя.

### Schema Versioning в API

В каждом ответе возвращается `X-Schema-Version` header. Клиенты могут кешировать metadata и инвалидировать при изменении версии.

```
X-Schema-Version: 14
X-Schema-Entity: customer
```
