# Спецификация подсистемы Inventory / WMS

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## Обзор и архитектурные принципы

Подсистема Inventory предназначена для управления складскими запасами (Warehouse Management System). 
**Главная философия**: Единый источник правды — это **регистр движений (ledger)**. 
Остатки НИКОГДА не хранятся в виде простого поля `product.quantity`. Все остатки вычисляются агрегацией записей из `StockLedger`.

### Два независимых регистра

Резерв **не является физическим движением товара**, поэтому ведётся отдельным регистром:

| Регистр | Что фиксирует | На что влияет |
|---|---|---|
| `StockLedger` | физическое перемещение единиц: приёмка, отгрузка, перемещение, корректировка, списание, возврат | `quantity_on_hand` |
| `ReservationLedger` | обязательство отгрузить единицы под конкретный заказ | `quantity_reserved` |

Смешивать регистры запрещено. Если записать резерв проводкой в `StockLedger`, сумма регистра перестанет равняться фактическому остатку, и критерий приёмки AC-004 («сумма Stock Ledger воспроизводит текущий остаток») станет невыполнимым.

**Инварианты:**

- `INV-01`: `quantity_on_hand = SUM(StockLedger.quantity)` по паре `product_variant_id × warehouse_id`.
- `INV-02`: `quantity_reserved = SUM(ReservationLedger.quantity)` по той же паре; результат всегда `>= 0`.
- `INV-03`: `quantity_available = quantity_on_hand − quantity_reserved`.

Полный перечень инвариантов и способ их проверки — `pilot1/PILOT-1-INVARIANTS.md`.

## Базовая модель данных

### Склады и топология
- **Warehouse (Склад)**: `id`, `name`, `address`, `type` (main, transit, virtual).
- **WarehouseLocation**: Иерархическая структура зон хранения (zone / aisle / rack / shelf).
- **Bin (Ячейка)**: Конкретное место хранения (привязка к определенным товарам).

### Stock Ledger (Регистр физических движений)
Append-only таблица (только добавление) всех движений товара.
- **Fields**: `id`, `tenant_id`, `created_at`.
- **movement_type**: `receipt`, `shipment`, `transfer_in`, `transfer_out`, `adjustment`, `count_correction`, `write_off`, `return_in`, `return_out`, `production_in`, `production_out`.
- **Relations**: `product_variant_id`, `warehouse_id`, `location_id`.
- **quantity**: Положительное значение = приход, отрицательное = расход.
- **References**: `reference_type` (order, purchase_order, transfer, adjustment, production), `reference_id`.
- **Tracking**: `lot_id`, `serial_number_id`.
- **Financial**: `cost_per_unit` (Money: `BIGINT` в минимальных единицах + `currency_code`).
- **Audit**: `created_by`.

Типы `reservation` и `reservation_release` в этом регистре **отсутствуют** — они принадлежат `ReservationLedger`.

### Reservation Ledger (Регистр резервов)
Append-only таблица обязательств по отгрузке.
- **Fields**: `id`, `tenant_id`, `created_at`, `created_by`.
- **entry_type**: `reservation` (`quantity > 0`), `reservation_release` (`quantity < 0`).
- **Relations**: `product_variant_id`, `warehouse_id`.
- **References**: `order_id` обязателен — резерв всегда существует под конкретный заказ.
- Резерв не изменяет `quantity_on_hand` и не порождает записей в `StockLedger`.

### Stock Balance (Остатки)
Проекция обоих регистров: материализованное представление или кэшируемая таблица для быстрого доступа. Проекция никогда не является источником истины и может быть полностью пересобрана из регистров.
- `product_variant_id`, `warehouse_id`.
- `quantity_on_hand`: Фактический остаток на складе (проекция `StockLedger`).
- `quantity_reserved`: Зарезервировано под заказы (проекция `ReservationLedger`).
- `quantity_available`: Доступно для продажи (`on_hand - reserved`).
- `quantity_incoming`: Ожидается к поступлению (открытые Purchase Orders). **[FUTURE]** — требует модуля Procurement, вне Pilot 1.
- `last_movement_at`: Время последнего движения.

## Складские документы
Основания для создания записей в регистрах.
- **GoodsReceipt**: Приемка товаров. В Pilot 1 создаётся вручную и не требует Purchase Order; ссылка на Purchase Order добавляется вместе с модулем Procurement.
- **Shipment**: Отгрузка товаров (на основании Order).
- **Transfer**: Перемещение между складами или ячейками. **[FUTURE]**
- **Adjustment**: Ручная корректировка с указанием причины.
- **InventoryCount**: Инвентаризация (генерирует `count_correction`). **[FUTURE]**
- **WriteOff**: Списание брака или просрочки. **[FUTURE]**

## Система резервирования
- При подтверждении заказа создаётся запись `reservation` в `ReservationLedger`; `quantity_on_hand` при этом не меняется.
- **Reservation**: `order_id`, `product_variant_id`, `warehouse_id`, `quantity`, `reserved_at`.
- Проверка доступности и запись резерва выполняются в одной транзакции с блокировкой строки баланса (`SELECT ... FOR UPDATE`), иначе два параллельных подтверждения зарезервируют один и тот же остаток.
- Снятие резерва (`reservation_release`) происходит при отгрузке (Shipment) или отмене заказа. При отгрузке release и расходная проводка `shipment` выполняются в одной транзакции.
- **Дефицит**: если `quantity_available` меньше требуемого, подтверждение заказа **отклоняется** с перечнем недостающих позиций (BF-02, шаг 3).
- **Backorder** **[FUTURE]**: продажа при `quantity_available = 0` с переводом заказа в состояние backorder. В Pilot 1 не поддерживается, поскольку противоречит правилу отклонения дефицита.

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
        ulid id PK
        ulid tenant_id FK
        string movement_type
        ulid product_variant_id FK
        ulid warehouse_id FK
        int quantity "signed"
        string reference_type
        ulid reference_id
    }
    ReservationLedger {
        ulid id PK
        ulid tenant_id FK
        string entry_type "reservation | reservation_release"
        ulid product_variant_id FK
        ulid warehouse_id FK
        ulid order_id FK
        int quantity "signed"
    }
    StockBalance {
        ulid product_variant_id FK
        ulid warehouse_id FK
        int quantity_on_hand "projection of StockLedger"
        int quantity_reserved "projection of ReservationLedger"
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
    Warehouse ||--o{ ReservationLedger : "records"
    ProductVariant ||--o{ StockLedger : "moves"
    ProductVariant ||--o{ ReservationLedger : "reserved in"
    Warehouse ||--o{ StockBalance : "maintains"
    ProductVariant ||--o{ StockBalance : "tracked in"
    Lot ||--o{ StockLedger : "referenced by"
    SerialNumber ||--o{ StockLedger : "referenced by"
```

### Stock Movement Flow

```mermaid
flowchart TD
    subgraph Inbound
        PO["Purchase Order (FUTURE)"] -.-> GR[Goods Receipt]
        MAN[Manual receipt] --> GR
        GR --> |+ receipt| SL[(Stock Ledger)]
    end
    
    subgraph Outbound
        ORD[Sales Order] --> RES[Reservation]
        RES --> |+ reservation| RL[(Reservation Ledger)]
        ORD --> SHP[Shipment]
        SHP --> |- reservation_release| RL
        SHP --> |- shipment| SL
    end
    
    subgraph Internal
        INV[Inventory Count] --> ADJ[Adjustment]
        ADJ --> |+/- Count Correction| SL
        
        TR[Transfer Request] --> | - Transfer Out| SL
        TR --> | + Transfer In| SL
    end
    
    SL --> |projection| SB["Stock Balance: on_hand"]
    RL --> |projection| SBR["Stock Balance: reserved"]
    SB --> AV["available = on_hand - reserved"]
    SBR --> AV
```
