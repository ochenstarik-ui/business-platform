# 03-COMMERCE-ERD: Электронная коммерция и Каталог (Commerce)

Описывает структуру каталога товаров, ценообразования, корзины, заказов и платежей.

> **Соглашения ERD.** `uuid` обозначает суррогатный первичный ключ; физически это ULID в `VARCHAR(26)`. Денежные поля — `bigint *_minor` плюс `currency_code` (ISO 4217); `decimal` для денег запрещён. Все tenant-owned таблицы содержат `tenant_id`.
>
> **Сторона заказа.** `ORDER` ссылается на CRM `Contact` или `Company` парой `customer_type` + `customer_id`. Отдельной таблицы `CUSTOMER` в модели нет (`06-SOURCE-OF-TRUTH.md`), поэтому обычный внешний ключ здесь неприменим.
>
> **Статусы.** Значения `status` на диаграмме иллюстративны. Нормативный набор состояний Pilot 1 задан в `pilot1/PILOT-1-STATE-MACHINES.md`.

```mermaid
erDiagram
    PRODUCT_CATEGORY ||--o{ PRODUCT : categorizes
    PRODUCT_CATEGORY ||--o{ PRODUCT_CATEGORY : parent_child
    BRAND ||--o{ PRODUCT : brands
    
    PRODUCT ||--o{ PRODUCT_VARIANT : has
    PRODUCT ||--o{ ATTRIBUTE_VALUE : assigned
    ATTRIBUTE ||--o{ ATTRIBUTE_VALUE : defines
    
    PRICE_LIST ||--o{ PRICE : contains
    PRODUCT_VARIANT ||--o{ PRICE : priced_by
    
    CART ||--o{ CART_ITEM : contains
    CART_ITEM }o--|| PRODUCT_VARIANT : references
    
    ORDER ||--o{ ORDER_LINE : contains
    ORDER_LINE }o--|| PRODUCT_VARIANT : references
    
    ORDER ||--o{ PAYMENT : paid_via
    ORDER ||--o{ REFUND : processes
    ORDER ||--o{ RETURN : subject_to
    
    PROMOTION ||--o{ DISCOUNT : grants
    COUPON ||--o{ DISCOUNT : triggered_by
    ORDER ||--o{ DISCOUNT : applies
    
    TAX ||--o{ TAX_RATE : defines
    ORDER_LINE ||--o{ TAX_RATE : taxed_at

    PRODUCT {
        uuid id PK
        uuid tenant_id FK
        string name
        string slug
        string description
        string status "Draft, Active, Archived"
    }

    PRODUCT_VARIANT {
        uuid id PK
        uuid tenant_id FK
        uuid product_id FK
        string sku
        string barcode
        jsonb attributes "Denormalized for quick access"
    }

    ORDER {
        uuid id PK
        uuid tenant_id FK
        string customer_type "contact | company"
        uuid customer_id "polymorphic, no FK"
        string order_number
        string status "see PILOT-1-STATE-MACHINES"
        bigint total_amount_minor
        bigint tax_amount_minor
        bigint discount_amount_minor
        string currency_code
        timestamp created_at
    }

    ORDER_LINE {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        uuid variant_id FK
        string name_snapshot
        string sku_snapshot
        integer quantity
        bigint unit_price_minor
        bigint total_line_price_minor
        string currency_code
    }

    PAYMENT {
        uuid id PK
        uuid tenant_id FK
        uuid order_id FK
        string method
        string status
        string transaction_id
        bigint amount_minor
        string currency_code
    }
```
