# 03-COMMERCE-ERD: Электронная коммерция и Каталог (Commerce)

Описывает структуру каталога товаров, ценообразования, корзины, заказов и платежей.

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
        uuid product_id FK
        string sku
        string barcode
        jsonb attributes "Denormalized for quick access"
    }

    ORDER {
        uuid id PK
        uuid customer_id FK
        string order_number
        string status "Pending, Processing, Completed, Cancelled"
        decimal total_amount
        decimal tax_amount
        decimal discount_amount
        timestamp created_at
    }

    ORDER_LINE {
        uuid id PK
        uuid order_id FK
        uuid variant_id FK
        integer quantity
        decimal unit_price
        decimal total_line_price
    }

    PAYMENT {
        uuid id PK
        uuid order_id FK
        string method
        string status
        string transaction_id
        decimal amount
    }
```
