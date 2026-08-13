# Подсистема Закупок (Procurement)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор подсистемы
Подсистема `Procurement` отвечает за автоматизацию процессов снабжения, управление поставщиками, формирование и отслеживание заказов на закупку, а также за контроль поступления товаров на склад. Подсистема построена как модульный компонент единой платформы Business Platform и использует общие справочники (Products, Users, Warehouses).

## 2. Основные сущности (Entities)

### 2.1 Supplier (Поставщик)
Описывает контрагента, поставляющего товары или услуги.

*   **Таблица**: `suppliers`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `name` (String, NN) — Наименование компании
    *   `tax_id` (String) — ИНН/Tax ID
    *   `currency_code` (String, FK -> Currencies)
    *   `payment_terms` (String) — Условия оплаты (например, `net_30`)
    *   `rating` (Integer, 1-5) — Внутренний рейтинг поставщика
    *   `contact_info` (JSONB) — Телефоны, email, адреса
    *   `is_active` (Boolean, default: true)
*   **Связи**: 1:M к `PurchaseOrder`, 1:M к `SupplierPriceList`

### 2.2 PurchaseRequest (Заявка на закупку)
Внутренняя заявка на приобретение товаров, часто генерируется автоматически при падении остатков (reorder point).

*   **Таблица**: `purchase_requests`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `requester_id` (UUID, FK -> Users)
    *   `target_date` (Date) — Желаемая дата поставки
    *   `status` (Enum: `draft`, `submitted`, `approved`, `rejected`, `fulfilled`)
    *   `warehouse_id` (UUID, FK -> Warehouses)
*   **Связи**: 1:M к `PurchaseRequestLine`, 1:1 к `PurchaseOrder`

### 2.3 PurchaseOrder (Заказ на закупку)
Официальный документ-заказ, отправляемый поставщику.

*   **Таблица**: `purchase_orders`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `supplier_id` (UUID, FK -> Suppliers)
    *   `status` (Enum) — Текущий статус заказа
    *   `total_amount` (Decimal)
    *   `expected_delivery_date` (Date)
*   **Связи**: 1:M к `PurchaseOrderLine`, 1:M к `GoodsReceipt`

### 2.4 GoodsReceipt & SupplierReturn
Регистрация фактического поступления товаров (`GoodsReceipt`) и возвратов (`SupplierReturn`).

*   **Поля GoodsReceipt**: `id`, `purchase_order_id`, `warehouse_id`, `receipt_date`, `status`
*   **Поля SupplierReturn**: `id`, `supplier_id`, `goods_receipt_id`, `return_date`, `reason`

## 3. Жизненный цикл и Статусы (State Machine)

### Purchase Order State Machine

```mermaid
stateDiagram-v2
    [*] --> draft: Создан
    draft --> sent: Отправлен поставщику
    sent --> confirmed: Подтвержден поставщиком
    sent --> cancelled: Отклонен/Отменен
    confirmed --> partially_received: Частичная приемка
    confirmed --> received: Полная приемка
    partially_received --> received: Довоз остатков
    partially_received --> closed: Закрыт (без довоза)
    received --> closed: Сверка инвойса и оплата завершена
    closed --> [*]
    cancelled --> [*]
```

## 4. Бизнес-процессы и алгоритмы

### 4.1 Procurement Planning (Автоматический заказ)
*   Job: `InventoryReplenishmentJob` запускается ежедневно/ежечасно.
*   Логика: Если `current_stock + incoming_stock < reorder_point`, система генерирует `PurchaseRequest`.
*   Событие: `InventoryReorderTriggered`.

### 4.2 Трехсторонняя сверка (3-way match)
Проверка соответствия документов перед оплатой:
1.  **Purchase Order** (Что мы заказали и по какой цене).
2.  **Goods Receipt** (Что фактически приехало на склад).
3.  **Supplier Invoice** (Что выставил поставщик к оплате).
*API Endpoint*: `POST /api/v1/procurement/invoices/:id/match` — возвращает массив расхождений (`Delivery Variance`) для принятия решения (оплата / частичная оплата / претензия).

## 5. Интеграции
*   **Inventory (Склад)**: Проведение `GoodsReceipt` автоматически генерирует складскую транзакцию (увеличение `stock_level`).
*   **Finance (Финансы)**: `PurchaseOrder` в статусе `closed` создает Expense (Расход) и кредиторскую задолженность в финансовом модуле.
*   **Automation**: Настройка webhook-ов и триггеров (например, отправка email поставщику при переходе PO в статус `sent`).

## 6. ER Диаграмма подсистемы

```mermaid
erDiagram
    Supplier ||--o{ PurchaseOrder : creates
    Supplier ||--o{ SupplierPriceList : provides
    SupplierPriceList }|--|| Product : quotes
    PurchaseRequest ||--o{ PurchaseOrder : fulfilled_by
    PurchaseOrder ||--|{ PurchaseOrderLine : contains
    PurchaseOrderLine }|--|| Product : references
    PurchaseOrder ||--o{ GoodsReceipt : receives
    GoodsReceipt ||--|{ GoodsReceiptLine : logs
    GoodsReceipt ||--o{ SupplierReturn : returns
```

## 7. Права доступа (Permissions)
*   `procurement.view`: Просмотр заказов.
*   `procurement.create`: Создание черновиков PO.
*   `procurement.approve`: Перевод статуса в `sent` / утверждение расходов.
*   `procurement.receive`: Оформление `GoodsReceipt`.
