# Подсистема Search

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Подсистема глобального поиска обеспечивает быстрый, релевантный и безопасный поиск по всем сущностям Business Platform с учетом прав доступа пользователя.

## 1. Область и типы поиска (Search Scope & Types)

- **Quick Search (Глобальный поиск):** Строка поиска в верхней панели UI (Command Palette). Возвращает агрегированные результаты по всем модулям системы с быстрым переходом.
- **Entity Search:** Локальный поиск в списках конкретной сущности (например, поиск только по клиентам в CRM) с поддержкой сложных фильтров и фасетов.
- **Full-text Search:** Полнотекстовый поиск по длинным текстам (CMS-контент, комментарии, заметки к сделкам).

## 2. Архитектура хранилища поиска (Architecture Options)

Для обеспечения баланса между сложностью инфраструктуры и качеством поиска принят комбинированный подход:
- **Primary (PostgreSQL Full-Text Search):** Основной движок. Использует типы `tsvector` и `tsquery`, GIN-индексы. Покрывает 95% бизнес-требований. Не требует внешних сервисов для on-premise развертываний начального уровня.
- **Optional/Enterprise (Meilisearch):** Используется для крупных SaaS-кластеров и Enterprise on-premise. Обеспечивает typo tolerance (устойчивость к опечаткам), мгновенный поиск (Instant Search) и продвинутое ранжирование.

*Архитектурное решение: На уровне ядра (Modular Monolith) абстрагировать поисковый движок. По умолчанию писать в PostgreSQL, при наличии конфигурации зеркалировать в Meilisearch.*

## 3. Индексирование (Search Index)

Используется общая сущность `SearchIndex` для нормализации данных перед поиском.

- **Синхронное индексирование:** Легковесные операции (изменение имени контакта) обновляют индекс в той же транзакции.
- **Асинхронное индексирование (Event Consumer):** Массовые обновления или тяжелые тексты обновляют индекс через очередь событий (Event Bus), обеспечивая высокую производительность записи.
- **Full Re-index Job:** Служебный worker для полной переиндексации при изменении структуры или миграции на Meilisearch.

## 4. Индексируемые сущности и поля

Примеры настройки индекса:
- **Contact:** `name`, `email`, `phone`, `company`
- **Company:** `name`, `tax_id`, `industry`
- **Deal:** `title`, `notes` (текст)
- **Product:** `name`, `sku`, `barcode`, `description`
- **Order:** `order_number`, `customer_name`
- **Task:** `title`, `description`
- **Page/Post (CMS):** `title`, `content`
- **Custom Entity:** Поля, помеченные флагом `searchable` в конфигураторе.

## 5. Формат ответа поиска (Search Result Format)

Унифицированный контракт ответа API:
```json
{
  "result_type": "product",
  "id": "01H2X...",
  "title": "Apple MacBook Pro M3",
  "subtitle": "SKU: MAC-M3-14",
  "icon": "laptop",
  "url": "/commerce/products/01H2X...",
  "highlight": "Apple MacBook <b>Pro</b> M3",
  "score": 0.89
}
```

## 6. Управление доступом (Permissions in Search)

Безопасность является критической частью поиска. Пользователь не должен видеть существование записей, к которым у него нет доступа.
- **Row-Level Security (RLS) в PostgreSQL:** Права накладываются на этапе выполнения SQL-запроса через JOIN с таблицей разрешений или политики RLS.
- **Tenant Isolation:** В Meilisearch тенант изолируется через префиксы индексов или tenant-токены (Tenant Token).
- Безопасность применяется во время поиска (at search time), а не фильтруется после (пост-фильтрация ломает пагинацию).

## 7. Аналитика поиска (Search Analytics)

Система собирает деперсонализированные логи запросов:
- Топ популярных запросов.
- Запросы без результатов (Zero-result searches) для выявления недостающих товаров или проблем в UI.
- Конверсия "Поиск -> Действие" (Search-to-action conversion).

## 8. Диаграмма архитектуры (Search Architecture)

```mermaid
graph TD
    Client[Web / Mobile Client] -->|Search Query| API[API Gateway]
    API --> Auth[Auth & Permission Guard]
    Auth --> SearchService[Search Service]
    
    SearchService -->|Fallback/Primary| PG[(PostgreSQL FTS<br/>SearchIndex Table)]
    SearchService -->|Enterprise| MS[(Meilisearch)]
    
    EventBus((Event Bus)) -->|Entity.Created<br/>Entity.Updated| IndexWorker[Indexer Worker]
    IndexWorker --> PG
    IndexWorker --> MS
    
    SearchService --> AnalyticsDB[(Analytics DB)]
```
