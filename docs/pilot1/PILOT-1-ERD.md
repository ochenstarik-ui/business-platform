# Pilot 1 — ERD и транзакционные границы

**Статус:** Normative for Pilot 1
**Закрывает:** discovery-результат №4 из `99-PILOT-1-DELIVERY-PLAN.md`

Документ определяет модель данных обязательного объёма Pilot 1. ERD в `docs/erd/` описывают целевую платформу и являются reference; при расхождении действует этот файл.

## 1. Соглашения

| Аспект | Правило |
|---|---|
| Первичный ключ | ULID, хранится как `VARCHAR(26)` |
| Изоляция | каждая таблица содержит `tenant_id`; RLS включён |
| Время | `TIMESTAMPTZ` в UTC; во всех таблицах `created_at`, `updated_at` |
| Мягкое удаление | `deleted_at` для справочников; регистры удалению не подлежат |
| Деньги | `*_amount BIGINT` в минимальных единицах + `currency_code CHAR(3)` |
| Конкурентность | `version INTEGER` на изменяемых агрегатах |
| Сторона заказа | `customer_type` (`contact`\|`company`) + `customer_id`, без FK |

## 2. Диаграмма

```mermaid
erDiagram
    TENANT ||--o{ USER : has
    TENANT ||--o{ CONTACT : owns
    TENANT ||--o{ COMPANY : owns
    TENANT ||--o{ PRODUCT : owns
    TENANT ||--o{ WAREHOUSE : owns
    TENANT ||--o{ ACCOUNT : owns

    COMPANY ||--o{ CONTACT : employs
    CONTACT ||--o{ DEAL : stakeholder
    COMPANY ||--o{ DEAL : counterparty
    PIPELINE ||--o{ PIPELINE_STAGE : contains
    PIPELINE_STAGE ||--o{ DEAL : holds
    DEAL ||--o{ TASK : has
    DEAL ||--o| ORDER : converts_to

    PRODUCT ||--o{ PRODUCT_VARIANT : has
    PRODUCT_VARIANT ||--o{ ORDER_ITEM : ordered_as
    PRODUCT_VARIANT ||--o{ STOCK_LEDGER_ENTRY : moves
    PRODUCT_VARIANT ||--o{ RESERVATION_LEDGER_ENTRY : reserved_as

    ORDER ||--o{ ORDER_ITEM : contains
    ORDER ||--o{ ORDER_STATE_TRANSITION : logs
    ORDER ||--o{ RESERVATION_LEDGER_ENTRY : reserves
    ORDER ||--o{ SHIPMENT : fulfilled_by
    ORDER ||--o{ PAYMENT : paid_by
    ORDER ||--o{ RETURN : returned_by

    SHIPMENT ||--o{ STOCK_LEDGER_ENTRY : writes_off
    GOODS_RECEIPT ||--o{ STOCK_LEDGER_ENTRY : receives
    RETURN ||--o{ STOCK_LEDGER_ENTRY : restores

    PAYMENT ||--o{ FINANCE_LEDGER_ENTRY : posts
    ACCOUNT ||--o{ FINANCE_LEDGER_ENTRY : holds

    WAREHOUSE ||--o{ STOCK_LEDGER_ENTRY : records
    WAREHOUSE ||--o{ RESERVATION_LEDGER_ENTRY : records

    TENANT {
        ulid id PK
        string name
        string base_currency_code
        string timezone
    }
    USER {
        ulid id PK
        ulid tenant_id FK
        string email
        string password_hash
        string status
    }
    CONTACT {
        ulid id PK
        ulid tenant_id FK
        ulid company_id FK "nullable"
        string first_name
        string last_name
        string email
        string phone
        jsonb custom_fields
    }
    COMPANY {
        ulid id PK
        ulid tenant_id FK
        string name
        string tax_number
        jsonb custom_fields
    }
    DEAL {
        ulid id PK
        ulid tenant_id FK
        ulid stage_id FK
        string customer_type "contact | company"
        ulid customer_id
        string title
        bigint amount
        string currency_code
        string status "open | won | lost"
        ulid owner_id FK
    }
    TASK {
        ulid id PK
        ulid tenant_id FK
        string entity_type
        ulid entity_id
        string title
        date due_date
        string status
        ulid assignee_id FK
    }
    PRODUCT {
        ulid id PK
        ulid tenant_id FK
        ulid category_id FK
        string name
        string status
    }
    PRODUCT_VARIANT {
        ulid id PK
        ulid tenant_id FK
        ulid product_id FK
        string sku
        string barcode
        bigint price
        string currency_code
    }
    ORDER {
        ulid id PK
        ulid tenant_id FK
        ulid deal_id FK "nullable"
        string customer_type "contact | company"
        ulid customer_id
        ulid warehouse_id FK
        string order_number
        string status
        bigint total_amount
        string currency_code
        int version
    }
    ORDER_ITEM {
        ulid id PK
        ulid tenant_id FK
        ulid order_id FK
        ulid product_variant_id FK
        string name_snapshot
        string sku_snapshot
        int quantity
        bigint unit_price
        bigint line_total
        string currency_code
    }
    ORDER_STATE_TRANSITION {
        ulid id PK
        ulid tenant_id FK
        ulid order_id FK
        string from_status
        string to_status
        ulid actor_id FK
        timestamp occurred_at
    }
    WAREHOUSE {
        ulid id PK
        ulid tenant_id FK
        string name
        string type
    }
    STOCK_LEDGER_ENTRY {
        ulid id PK
        ulid tenant_id FK
        ulid product_variant_id FK
        ulid warehouse_id FK
        string movement_type
        int quantity "signed"
        string reference_type
        ulid reference_id
        ulid created_by FK
    }
    RESERVATION_LEDGER_ENTRY {
        ulid id PK
        ulid tenant_id FK
        ulid product_variant_id FK
        ulid warehouse_id FK
        ulid order_id FK
        string entry_type "reservation | reservation_release"
        int quantity "signed"
    }
    GOODS_RECEIPT {
        ulid id PK
        ulid tenant_id FK
        ulid warehouse_id FK
        string status
        timestamp received_at
    }
    SHIPMENT {
        ulid id PK
        ulid tenant_id FK
        ulid order_id FK
        ulid warehouse_id FK
        string status
        timestamp shipped_at
    }
    RETURN {
        ulid id PK
        ulid tenant_id FK
        ulid order_id FK
        string status
        string reason
    }
    ACCOUNT {
        ulid id PK
        ulid tenant_id FK
        string name
        string type "cash | bank | acquiring"
        string currency_code
    }
    PAYMENT {
        ulid id PK
        ulid tenant_id FK
        ulid order_id FK
        ulid account_id FK
        string method
        string status
        string provider_reference
        bigint amount
        string currency_code
    }
    FINANCE_LEDGER_ENTRY {
        ulid id PK
        ulid tenant_id FK
        ulid account_id FK
        ulid payment_id FK "nullable"
        string entry_type "debit | credit"
        bigint amount
        string currency_code
        ulid compensates_id FK "nullable"
    }
```

## 3. Append-only регистры

Три таблицы никогда не обновляются и не удаляются:

- `stock_ledger_entry` — физические движения товара;
- `reservation_ledger_entry` — обязательства по отгрузке;
- `finance_ledger_entry` — денежные проводки.

Исправление ошибки выполняется новой компенсирующей записью со ссылкой `compensates_id`. На эти таблицы устанавливается запрет `UPDATE`/`DELETE` на уровне роли БД, а не только на уровне приложения.

`stock_balance` является **проекцией** и может быть полностью пересобрана из регистров.

## 4. Транзакционные границы

| Операция | Одна транзакция включает | Гарантия |
|---|---|---|
| Confirm Order | блокировка строк баланса (`FOR UPDATE`), проверка доступности, `reservation`-проводки, смена статуса заказа, запись перехода, outbox | резерв не может превысить доступный остаток |
| Register Payment | вставка `payment`, вставка `finance_ledger_entry`, смена статуса заказа, outbox | оплата и проводка появляются вместе или не появляются вовсе |
| Confirm Shipment | `reservation_release`, расход в `stock_ledger_entry`, статус отгрузки и заказа, outbox | остаток и резерв не расходятся |
| Accept Return | приход в `stock_ledger_entry`, компенсирующая финансовая проводка, статус заказа, outbox | склад и финансы компенсируются согласованно |
| Cancel Order | `reservation_release`, при наличии оплаты — компенсирующая проводка, статус, outbox | резерв не «зависает» |

Уровень изоляции для этих операций — `READ COMMITTED` с явной блокировкой строк; для reconciliation-отчётов допускается `REPEATABLE READ`.

**Правило outbox:** событие пишется в таблицу `outbox` **в той же транзакции**, что и изменение данных. Публикация в очередь выполняется отдельным воркером. Прямая публикация из бизнес-кода запрещена.

## 5. Обязательные ограничения БД

```sql
-- Деньги и количество
ALTER TABLE order_item ADD CONSTRAINT chk_qty_positive CHECK (quantity > 0);
ALTER TABLE payment ADD CONSTRAINT chk_amount_positive CHECK (amount > 0);

-- Сторона заказа
ALTER TABLE orders ADD CONSTRAINT chk_customer_type
    CHECK (customer_type IN ('contact', 'company'));

-- Уникальность в пределах tenant
CREATE UNIQUE INDEX uq_variant_sku ON product_variant (tenant_id, sku)
    WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_order_number ON orders (tenant_id, order_number);

-- Идемпотентность
CREATE UNIQUE INDEX uq_idempotency ON idempotency_key (tenant_id, key, endpoint);
CREATE UNIQUE INDEX uq_payment_provider_ref ON payment (tenant_id, provider_reference)
    WHERE provider_reference IS NOT NULL;

-- Один активный резерв на пару заказ/вариант не требуется:
-- резерв ведётся проводками, суммарное значение проверяется инвариантом INV-02.
CREATE INDEX idx_reservation_lookup
    ON reservation_ledger_entry (tenant_id, product_variant_id, warehouse_id);
```

## 6. Что сознательно не входит в модель Pilot 1

`cart`, `price_list`, `discount`, `promotion`, `coupon`, `tax_rate`, `lot`, `serial_number`, `transfer`, `inventory_count`, `purchase_order`, `invoice`, `budget`, `department`, `team`. Их появление требует отдельного `REQ-*` и решения Product Owner (`47-MVP.md`, §7).
