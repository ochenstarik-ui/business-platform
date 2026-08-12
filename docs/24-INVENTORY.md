# Спецификация подсистемы Inventory / WMS

## Обзор и архитектурные принципы

Подсистема Inventory предназначена для управления складскими запасами (Warehouse Management System). 
**Главная философия**: Единый источник правды — это **регистр движений (ledger)**. 
Остатки НИКОГДА не хранятся в виде простого поля `product.quantity`. Все остатки вычисляются агрегацией записей из `StockLedger`.

## Базовая модель данных

### Склады и топология
- **Warehouse (Склад)**: `id`, `name`, `address`, `type` (main, transit, virtual).
- **WarehouseLocation**: Иерархическая структура зон хранения (zone / aisle / rack / shelf).
- **Bin (Ячейка)**: Конкретное место хранения (привязка к определенным товарам).

### Stock Ledger (Регистр движений)
Append-only таблица (только добавление) всех движений товара.
- **Fields**: `id`, `tenant_id`, `created_at`.
- **movement_type**: `receipt`, `shipment`, `transfer_in`, `transfer_out`, `adjustment`, `count_correction`, `write_off`, `reservation`, `reservation_release`, `return_in`, `return_out`, `production_in`, `production_out`.
- **Relations**: `product_variant_id`, `warehouse_id`, `location_id`.
- **quantity**: Положительное значение = приход, отрицательное = расход.
- **References**: `reference_type` (order, purchase_order, transfer, adjustment, production), `reference_id`.
- **Tracking**: `lot_id`, `serial_number_id`.
- **Financial**: `cost_per_unit` (тип Money).
- **Audit**: `created_by`.

### Stock Balance (Остатки)
Материализованное представление или кэшируемая таблица для быстрого доступа.
- `product_variant_id`, `warehouse_id`.
- `quantity_on_hand`: Фактический остаток на складе.
- `quantity_reserved`: Зарезервировано под заказы.
- `quantity_available`: Доступно для продажи (`on_hand - reserved`).
- `quantity_incoming`: Ожидается к поступлению (открытые Purchase Orders).
- `last_movement_at`: Время последнего движения.

## Складские документы
Основания для создания записей в Ledger.
- **GoodsReceipt**: Приемка товаров (на основании Purchase Order).
- **Shipment**: Отгрузка товаров (на основании Order).
- **Transfer**: Перемещение между складами или ячейками.
- **Adjustment**: Ручная корректировка с указанием причины.
- **InventoryCount**: Инвентаризация (генерирует `count_correction`).
- **WriteOff**: Списание брака или просрочки.

## Система резервирования
- При подтверждении заказа товар резервируется (создается движение типа `reservation`).
- **Reservation**: `order_id`, `product_variant_id`, `warehouse_id`, `quantity`, `reserved_at`.
- Снятие резерва (`reservation_release`) происходит при финальной отгрузке (Shipment) или отмене заказа.
- **Backorder**: Система позволяет продавать товар при `quantity_available = 0`, переводя заказ в статус backorder.

## Прослеживаемость (Traceability)

### Lot/Batch tracking (Партии)
- **Lot**: `batch_number`, `product_id`, `supplier`, `received_date`, `expiry_date`.
- Поддержка стратегии комплектации **FEFO** (First Expired First Out).
- Полная прослеживаемость: какие партии поступили от поставщика, в какие заказы клиентов были отгружены.

### Serial number tracking (Серийные номера)
- **SerialNumber**: `serial`, `product_variant_id`, `status` (available, reserved, sold, returned).
- Отслеживание жизненного цикла каждой индивидуальной единицы товара.

## Бизнес-процессы

### Инвентаризация (Inventory count)
1. Создание сессии инвентаризации (выбор склада, группы товаров).
2. Формирование Count sheet (для печати или мобильного приложения).
3. Ввод фактических количеств.
4. Расчет расхождений (Discrepancies vs Expected).
5. Утверждение инвентаризации (генерация проводок `count_correction`).
6. Сохранение истории для аудита.

### ABC анализ
- Автоматическая классификация товаров по скорости движения и выручке.
- **A**: Высокая ценность/оборачиваемость.
- **B**: Средняя.
- **C**: Низкая.
- Возможность ручного переопределения (manual override).

### Точки заказа (Reorder points)
- Установка неснижаемого остатка (Minimum stock level) для товара на складе.
- При падении остатка ниже Reorder point автоматически генерируется заявка на закупку (purchase request).
- Вычисление EOQ (Economic order quantity).

## События (Events)
- `stock.received`
- `stock.reserved`
- `stock.released`
- `stock.transferred`
- `stock.adjusted`
- `stock.level_low`

## Диаграммы

### Inventory ER Diagram

```mermaid
erDiagram
    Warehouse {
        uuid id PK
        string name
        string type
    }
    WarehouseLocation {
        uuid id PK
        uuid warehouse_id FK
        string zone
    }
    ProductVariant {
        uuid id PK
        string sku
    }
    StockLedger {
        uuid id PK
        string movement_type
        uuid product_variant_id FK
        uuid warehouse_id FK
        int quantity
        string reference_type
        uuid reference_id
    }
    StockBalance {
        uuid product_variant_id FK
        uuid warehouse_id FK
        int quantity_on_hand
        int quantity_reserved
    }
    Lot {
        uuid id PK
        string batch_number
        date expiry_date
    }
    SerialNumber {
        uuid id PK
        string serial
        string status
    }

    Warehouse ||--o{ WarehouseLocation : "has"
    Warehouse ||--o{ StockLedger : "records"
    ProductVariant ||--o{ StockLedger : "moves"
    Warehouse ||--o{ StockBalance : "maintains"
    ProductVariant ||--o{ StockBalance : "tracked in"
    Lot ||--o{ StockLedger : "referenced by"
    SerialNumber ||--o{ StockLedger : "referenced by"
```

### Stock Movement Flow

```mermaid
flowchart TD
    subgraph Inbound
        PO[Purchase Order] --> GR[Goods Receipt]
        GR --> |+ Receipt| SL[(Stock Ledger)]
    end
    
    subgraph Outbound
        ORD[Sales Order] --> RES[Reservation]
        RES --> |- Reservation| SL
        ORD --> SHP[Shipment]
        SHP --> |+ Release Res| SL
        SHP --> |- Shipment| SL
    end
    
    subgraph Internal
        INV[Inventory Count] --> ADJ[Adjustment]
        ADJ --> |+/- Count Correction| SL
        
        TR[Transfer Request] --> | - Transfer Out| SL
        TR --> | + Transfer In| SL
    end
    
    SL --> |Materialized View| SB[Stock Balance On-Hand/Reserved]
```
