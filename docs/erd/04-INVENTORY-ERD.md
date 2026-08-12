# 04-INVENTORY-ERD: Управление запасами и Склад (Inventory)

Описывает структуру складов, движений товаров, остатков, резервирования и инвентаризации.

```mermaid
erDiagram
    WAREHOUSE ||--o{ WAREHOUSE_LOCATION : contains
    WAREHOUSE_LOCATION ||--o{ BIN : sub_divides
    
    WAREHOUSE ||--o{ STOCK_LEDGER : tracks_movements
    BIN ||--o{ STOCK_LEDGER : records
    
    %% Materialized view / table for fast balance lookups
    WAREHOUSE ||--o{ STOCK_BALANCE : aggregates
    BIN ||--o{ STOCK_BALANCE : aggregates
    
    STOCK_BALANCE ||--o{ STOCK_RESERVATION : reserves
    
    WAREHOUSE ||--o{ INVENTORY_COUNT : conducts
    INVENTORY_COUNT ||--o{ INVENTORY_COUNT_LINE : verifies
    
    LOT ||--o{ STOCK_LEDGER : associated_with
    SERIAL_NUMBER ||--o{ STOCK_LEDGER : associated_with
    SERIAL_NUMBER }o--|| LOT : belongs_to

    WAREHOUSE {
        uuid id PK
        uuid tenant_id FK
        string code
        string name
        string address
        string status
    }

    STOCK_LEDGER {
        uuid id PK
        uuid warehouse_id FK
        uuid product_variant_id FK
        string transaction_type "Receipt, Issue, Transfer, Adjustment"
        string document_ref
        integer quantity_change
        timestamp created_at
    }

    STOCK_BALANCE {
        uuid id PK
        uuid warehouse_id FK
        uuid product_variant_id FK
        integer quantity_on_hand
        integer quantity_reserved
        integer quantity_available "Computed"
    }

    STOCK_RESERVATION {
        uuid id PK
        uuid balance_id FK
        uuid order_line_id FK
        integer quantity
        timestamp expires_at
    }

    INVENTORY_COUNT {
        uuid id PK
        uuid warehouse_id FK
        string status "Draft, InProgress, Completed, Approved"
        date scheduled_date
    }

    INVENTORY_COUNT_LINE {
        uuid id PK
        uuid count_id FK
        uuid product_variant_id FK
        integer expected_quantity
        integer actual_quantity
        integer variance
    }
```
