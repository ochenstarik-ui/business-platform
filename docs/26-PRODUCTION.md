# Подсистема Производства (Production)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор подсистемы
Подсистема `Production` предназначена для управления производственными процессами с фокусом на ресторанный бизнес (приготовление блюд, полуфабрикатов) и мелкое/сборочное производство. Она управляет рецептурами/BOM, производственными заказами, списанием сырья и оприходованием готовой продукции.

## 2. Основные сущности (Entities)

### 2.1 BillOfMaterials (BOM / Рецепт)
Описывает состав готового продукта и необходимое сырье.

*   **Таблица**: `boms`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `finished_product_id` (UUID, FK -> Products, NN)
    *   `quantity_produced` (Decimal, NN) — Выход продукта (например, 1 порция или 10 кг)
    *   `unit` (String) — Единица измерения выхода
    *   `type` (Enum: `recipe`, `assembly`) — Для разграничения ресторанного и сборочного контекста
    *   `instructions` (Text) — Пошаговая инструкция/техкарта

### 2.2 BOMLine (Строка рецепта)
*   **Таблица**: `bom_lines`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `bom_id` (UUID, FK -> BillOfMaterials)
    *   `raw_material_id` (UUID, FK -> Products)
    *   `quantity` (Decimal, NN) — Норма закладки
    *   `unit` (String) — Единица измерения
    *   `waste_percentage` (Decimal) — Процент потерь при обработке (важно для общепита)

### 2.3 ProductionOrder (Производственный заказ)
Задание на производство определенного объема готовой продукции.

*   **Таблица**: `production_orders`
*   **Поля**:
    *   `id` (UUID, PK)
    *   `bom_id` (UUID, FK -> BillOfMaterials)
    *   `target_quantity` (Decimal)
    *   `status` (Enum)
    *   `warehouse_id` (UUID, FK -> Warehouses) — Склад списания сырья и прихода готовой продукции
    *   `start_date` (DateTime)
    *   `end_date` (DateTime)

### 2.4 MaterialConsumption & ProductionOutput
Фиксация фактического расхода сырья и выпуска продукции.
*   **Variance tracking (Отклонения)**: Разница между нормативным расходом по BOM и фактическим `MaterialConsumption`.

## 3. Жизненный цикл и Статусы (State Machine)

### Production Order State Machine

```mermaid
stateDiagram-v2
    [*] --> draft: Создан
    draft --> planned: Спланирован / Резерв сырья
    planned --> in_progress: Передан в производство
    in_progress --> completed: Завершен (Выпуск оформлен)
    planned --> cancelled: Отменен
    draft --> cancelled: Отменен
    completed --> [*]
    cancelled --> [*]
```

## 4. Сценарии использования

### 4.1 Ресторанный сценарий (Food/Restaurant)
*   **Планирование**: Утреннее формирование `ProductionOrder` на заготовки (соусы, нарезанные овощи).
*   **Техкарты**: Использование поля `waste_percentage` (холодная/горячая обработка).
*   **Списание**: По факту продажи блюда (через POS) автоматически генерируется `ProductionOrder` на 1 порцию (режим auto-assembly) или списываются заранее приготовленные полуфабрикаты.

### 4.2 Мелкое производство (Small Manufacturing)
*   **Сборка**: `Production Stages` (этапы) — подготовка, сборка, упаковка.
*   **Контроль брака**: Учет `Waste/Scrap` (компонент поврежден при сборке) через сущность `WasteRecord` с указанием причины.

## 5. Расчет себестоимости (Cost Calculation)
Себестоимость готовой продукции рассчитывается динамически:
`Material Cost` = Сумма (`Actual Quantity Used` * `Average Cost` сырья на момент списания).
`Total Unit Cost` = `Material Cost` / `Actual Quantity Produced`.
*(В будущих фазах: добавление `Labor cost allocation` на основе времени выполнения)*.

## 6. Интеграции
*   **Inventory**: `MaterialConsumption` списывает сырье (создает stock move), `ProductionOutput` приходует готовую продукцию.
*   **Finance**: Перевод `ProductionOrder` в `completed` генерирует финансовые проводки капитализации себестоимости.
*   **Procurement**: Автоматическое создание `PurchaseRequest` при нехватке сырья для `planned` заказа.

## 7. ER Диаграмма подсистемы

```mermaid
erDiagram
    Product ||--o{ BillOfMaterials : is_produced_by
    BillOfMaterials ||--|{ BOMLine : requires
    BOMLine }|--|| Product : uses_raw_material
    BillOfMaterials ||--o{ ProductionOrder : template_for
    ProductionOrder ||--|{ MaterialConsumption : consumes
    ProductionOrder ||--|{ ProductionOutput : produces
    ProductionOrder ||--o{ WasteRecord : generates
    MaterialConsumption }|--|| Product : item
```
