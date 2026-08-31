# Архитектура Базы Данных (Database Architecture)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Документ описывает принципы проектирования, стратегии хранения данных и архитектуру базы данных для Business Platform.

## 1. Выбор СУБД: PostgreSQL

Основной базой данных для Business Platform выбран **PostgreSQL**.

### Обоснование (PostgreSQL vs MySQL)
- **Расширяемость и типы данных:** PostgreSQL обладает мощной поддержкой JSONB, что критично для хранения метаданных, пользовательских полей и настроек арендаторов (tenants).
- **Надежность и ACID:** Строгое соблюдение стандартов, продвинутые механизмы транзакций и блокировок (включая оптимистические и пессимистические).
- **Row-Level Security (RLS):** Встроенная поддержка политик безопасности на уровне строк, что является важнейшим механизмом глубокой защиты (defense-in-depth) для мультиарендной (multi-tenant) архитектуры.
- **Индексирование:** Широкий выбор индексов (B-Tree, GIN, GiST, BRIN), поддержка частичных (partial) и функциональных индексов, что необходимо для реализации `soft delete` и поиска по JSONB.
- **CTE и аналитика:** Мощные аналитические функции, оконные функции, рекурсивные CTE (важно для иерархических структур вроде подразделений и категорий).

## 2. Принципы проектирования схемы (Schema Design Principles)

Каждая таблица в системе должна соответствовать следующим строгим правилам:

1. **Первичные ключи (Primary Keys):**
   - Используются **ULID** (Universally Unique Lexicographically Sortable Identifier).
   - Хранятся как `VARCHAR(26)` — это baseline (`architecture-decisions.yaml` → `identifiers.primary_key`, `storage: varchar_26`). Обозначение `uuid` встречается только в ERD из-за ограничений нотации Mermaid и не является решением хранить ключ как UUID.
   - Обоснование: ULID сортируются по времени, что решает проблему фрагментации индексов (в отличие от случайных UUID v4) и позволяет использовать их для сортировки `ORDER BY id`.
2. **Временные метки (Timestamps):**
   - Все таблицы содержат поля: `created_at`, `updated_at`.
   - Значения всегда хранятся в **UTC**.
3. **Soft Delete (Мягкое удаление):**
   - Используется поле `deleted_at` (`TIMESTAMP NULL`).
   - Данные физически не удаляются (за исключением особых случаев очистки или требований GDPR).
   - Во всех запросах к таким таблицам обязательно добавляется условие `deleted_at IS NULL`.
   - Индексы, предназначенные для активных записей, должны быть частичными: `WHERE deleted_at IS NULL`.
4. **Мультиарендность (Multi-tenancy):**
   - Каждая таблица, содержащая данные, специфичные для арендатора, **обязательно** включает поле `tenant_id`.
5. **Деньги (Money):**
   - Финансовые значения хранятся **только как `BIGINT`** (в минимальных единицах: копейки, центы) плюс ISO 4217 `currency_code`.
   - Использование `FLOAT` или `REAL` строго запрещено.
   - Рядом всегда должно храниться поле `currency_code` (например, `VARCHAR(3)`: USD, RUB).

## 3. Стратегия мультиарендности

Используется стратегия **Shared Database, Shared Schema** (Общая база, общая схема) с обязательным ключом `tenant_id`.
Подробности описаны в документе [MULTITENANCY.md](./08-MULTITENANCY.md).

## 4. Стратегия миграций (Migrations Strategy)

- **Последовательные номерные миграции:** Файлы миграций именуются с использованием временных меток или порядковых номеров (например, `202310151200_create_users_table.sql`).
- **Иммутабельность:** После того как миграция была применена на staging/production и закоммичена в master-ветку, ее **строго запрещено изменять**. Любые исправления вносятся только новыми миграциями.
- Инструменты: Knex.js, Prisma Migrate или TypeORM migrations.

## 5. Транзакции и уровни изоляции

- **Оболочка (Pattern):** Использовать транзакции для любых операций, изменяющих более одной записи или затрагивающих несколько таблиц.
- **Уровень изоляции по умолчанию:** `Read Committed`.
- Для критичных финансовых операций (например, проводки, списание остатков склада) используется уровень `Repeatable Read` или `Serializable`, а также явные блокировки `SELECT ... FOR UPDATE`.

## 6. Стратегия индексирования

- **Обязательные индексы:**
  - `tenant_id` (часто в составе составного индекса).
  - Все внешние ключи (Foreign Keys).
  - Поля со статусами (например, `status`, `state`).
  - Поля для сортировки по умолчанию (`created_at`).
- **Частичные индексы (Partial Indexes):**
  - Создаются для уникальных ограничений и поиска активных записей. Пример: `CREATE UNIQUE INDEX idx_user_email ON users(email) WHERE deleted_at IS NULL;`
- **Составные индексы (Composite Indexes):**
  - Для типовых запросов. Например, `(tenant_id, status)` или `(tenant_id, created_at)`.
- **Full-text search:**
  - Использование GIN индексов над `tsvector` для реализации поиска.

## 7. Оптимистичные блокировки (Optimistic Locking)

Для предотвращения потери обновлений (Lost Update) при конкурентном редактировании (например, карточки товара) используется паттерн оптимистичной блокировки:
- Каждая такая таблица содержит поле `version` (`INTEGER DEFAULT 1`).
- При каждом `UPDATE` версия увеличивается: `SET version = version + 1 WHERE id = :id AND version = :old_version`.
- Если затронуто 0 строк, приложение выбрасывает ошибку конфликта (Conflict / 409).

## 8. Аудит и логирование (Audit Tables)

Для отслеживания изменений критичных сущностей используется отдельная таблица `audit_log`:
- Поля: `id`, `tenant_id`, `entity_type`, `entity_id`, `action` (CREATE, UPDATE, DELETE), `old_values` (JSONB), `new_values` (JSONB), `actor_id` (кто сделал), `created_at`.
- Запись в аудит может осуществляться через триггеры БД или на уровне сервисного слоя приложения.

## 9. Работа с большими массивами данных (Large Datasets)

Для таблиц с высоким объемом данных (`stock_movements`, `audit_log`, `events`):
- **Partitioning (Секционирование):** Использование декларативного партиционирования PostgreSQL по диапазонам дат (`RANGE`) — например, создание новой партиции каждый месяц.
- Это упрощает архивацию данных (отключение/удаление старых партиций) и ускоряет запросы с фильтрацией по датам.

## 10. Использование JSON/JSONB

- `JSONB` используется только для:
  - Custom fields (пользовательских полей арендатора).
  - Неструктурированных метаданных внешних интеграций.
  - Настроек сущности (settings).
  - Слепок данных (snapshot), например, в заказах (состояние товара на момент покупки).
- **Важно:** Не использовать JSONB для связей (relations) или ключевых полей бизнес-логики, по которым часто идет агрегация.

## 11. Пул соединений (Connection Pooling)

- На уровне инфраструктуры используется **PgBouncer** в режиме `Transaction pooling`.
- Это позволяет держать тысячи клиентских соединений, мультиплексируя их в небольшое количество реальных соединений с БД.
- Приложение должно быть готово к работе с `Transaction pooling` (не использовать session-level переменные, PREPARED STATEMENTS должны быть отключены или настроены особым образом).

## 12. Стратегия репликации (Read Replicas)

- Архитектура Primary-Replica.
- Все операции записи (INSERT, UPDATE, DELETE) маршрутизируются на Primary.
- Тяжелые аналитические запросы, генерация отчетов и поиск маршрутизируются на Read Replicas (через приложение или балансировщик).

## 13. Ограничения БД vs Уровень приложения

- **БД (Database-level):** Внешние ключи, уникальные индексы, `CHECK` констрейнты для обеспечения целостности (например, баланс >= 0), RLS.
- **Приложение (Application-level):** Сложная бизнес-валидация, проверка прав доступа (наряду с RLS), интеграционные проверки.

## 14. Пример структуры (Schema Snippets)

```sql
-- Таблица Арендаторов
CREATE TABLE tenants (
    id VARCHAR(26) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

-- Таблица Пользователей
CREATE TABLE users (
    id VARCHAR(26) PRIMARY KEY,
    tenant_id VARCHAR(26) REFERENCES tenants(id),
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);
CREATE UNIQUE INDEX idx_users_email_tenant ON users(tenant_id, email) WHERE deleted_at IS NULL;

-- Таблица Заказов
-- Сторона заказа задаётся типизированной ссылкой на CRM Contact или Company.
-- Отдельной таблицы customers не существует (см. 06-SOURCE-OF-TRUTH.md).
CREATE TABLE orders (
    id VARCHAR(26) PRIMARY KEY,
    tenant_id VARCHAR(26) NOT NULL REFERENCES tenants(id),
    customer_type VARCHAR(16) NOT NULL CHECK (customer_type IN ('contact', 'company')),
    customer_id VARCHAR(26) NOT NULL,
    total_amount BIGINT NOT NULL,
    currency_code CHAR(3) NOT NULL,
    status VARCHAR(50) NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX idx_orders_tenant_status ON orders(tenant_id, status);
CREATE INDEX idx_orders_tenant_customer ON orders(tenant_id, customer_type, customer_id);
```

> Полиморфная ссылка `customer_type + customer_id` не закрывается обычным внешним ключом. Ссылочная целостность обеспечивается на уровне приложения и проверяется reconciliation job (инвариант REF-01 в `pilot1/PILOT-1-INVARIANTS.md`).

## 15. ERD Диаграмма ядра (Core ERD)

```mermaid
erDiagram
    TENANT {
        string id PK
        string name
        string status
        timestamp created_at
    }
    USER {
        string id PK
        string tenant_id FK
        string email
        string role
    }
    ORGANIZATION {
        string id PK
        string tenant_id FK
        string name
    }
    PRODUCT {
        string id PK
        string tenant_id FK
        string name
        bigint price_minor
        string currency_code
    }
    ORDER {
        string id PK
        string tenant_id FK
        string customer_type "contact | company"
        string customer_id
        bigint total_amount_minor
        string currency_code
        string status
    }
    STOCK_LEDGER {
        string id PK
        string tenant_id FK
        string product_variant_id FK
        string warehouse_id FK
        int quantity "signed"
    }

    TENANT ||--o{ USER : has
    TENANT ||--o{ ORGANIZATION : manages
    TENANT ||--o{ PRODUCT : owns
    TENANT ||--o{ ORDER : processes
    TENANT ||--o{ STOCK_LEDGER : tracks
    PRODUCT ||--o{ STOCK_LEDGER : "recorded in"
```

> Диаграмма показывает только ядро. Полная модель Pilot 1 с транзакционными границами — `pilot1/PILOT-1-ERD.md`.

## 16. Производительность (Performance Considerations)

- Мониторинг "медленных запросов" (`pg_stat_statements`).
- Настройка `work_mem`, `shared_buffers`, `effective_cache_size` под конфигурацию сервера.
- Регулярный `VACUUM` (и тонкая настройка autovacuum для таблиц с высокой частотой обновлений).

## 17. Стратегия резервного копирования (Backup Strategy)

- **Полные бэкапы (Full backups):** Ежедневные дампы (pg_dump) или бинарные бэкапы (pgBaseBackup).
- **Точка во времени (Point-in-Time Recovery - PITR):** Непрерывное архивирование WAL (Write-Ahead Logs) в S3 (инструменты типа WAL-G или pgBackRest). Позволяет откатить состояние БД на любую секунду в прошлом до момента сбоя.
- Обязательное тестирование восстановления раз в месяц.
