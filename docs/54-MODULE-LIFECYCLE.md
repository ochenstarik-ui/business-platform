# 54 — Module Lifecycle

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

> **Связанные документы:** [34-MODULE-SYSTEM](./34-MODULE-SYSTEM.md) · [53-ENTITLEMENT-ENGINE](./53-ENTITLEMENT-ENGINE.md) · [55-MODULE-MONETIZATION](./55-MODULE-MONETIZATION.md)

## 1. Назначение

Этот документ описывает:
- Полный жизненный цикл модуля от манифеста до отключения
- Hard и Optional зависимости
- Процесс активации и деактивации
- Cross-module UI Extensions и события
- Принцип разделения Internal Capabilities и Commercial Products

## 2. Module Manifest (YAML)

Каждый модуль обязан содержать `manifest.yaml`:

```yaml
# manifest.yaml — обязательный файл каждого модуля
id: inventory
name: Inventory Management
version: 1.2.0
min_platform_version: 1.0.0

# ─── Зависимости ─────────────────────────────────────────────────────────────
dependencies:
  required:            # Hard dependencies — без них модуль не запустится
    - core
    - product-catalog  # Является Internal Platform Capability (не продаётся отдельно)
    - order-engine     # Является Internal Platform Capability

  optional:            # Soft dependencies — дают дополнительные возможности
    - procurement      # Если активен → появляется автозаказ при низком остатке
    - commerce         # Если активен → реальные остатки на витрине
    - finance          # Если активен → стоимость склада в финансах
    - production       # Если активен → списание материалов по BOM

# ─── Коммерческие права ───────────────────────────────────────────────────────
entitlements:
  module: inventory.enabled
  features:
    - inventory.multi_warehouse      # Мультисклад
    - inventory.serial_numbers       # Серийные номера
    - inventory.lot_tracking         # Партионный учёт
    - inventory.advanced_reports     # Расширенная аналитика остатков
  limits:
    - inventory.warehouses.max       # Максимум складов

# ─── База данных ─────────────────────────────────────────────────────────────
migrations:
  directory: ./migrations
  on_activate: run_pending
  on_deactivate: keep_data  # НИКОГДА не удалять данные автоматически

# ─── API ─────────────────────────────────────────────────────────────────────
api:
  prefix: /api/v1/inventory
  docs: /api/docs/inventory

# ─── Разрешения ──────────────────────────────────────────────────────────────
permissions:
  - inventory:warehouses:read
  - inventory:warehouses:write
  - inventory:stock:read
  - inventory:stock:write
  - inventory:movements:read
  - inventory:movements:write
  - inventory:reports:read

# ─── Навигация ───────────────────────────────────────────────────────────────
navigation:
  - id: inventory
    label: Склад
    icon: warehouse
    path: /inventory
    permission: inventory:stock:read
    children:
      - { label: Остатки, path: /inventory/stock }
      - { label: Движения, path: /inventory/movements }
      - { label: Склады, path: /inventory/warehouses }
      - { label: Инвентаризация, path: /inventory/audits }

# ─── События ─────────────────────────────────────────────────────────────────
events:
  emits:
    - inventory.stock_movement_created
    - inventory.stock_depleted
    - inventory.stock_replenished
    - inventory.warehouse_created
  consumes:
    - order.confirmed           # → резервирование товара
    - order.cancelled           # → возврат резерва
    - order.shipped             # → списание со склада
    - procurement.received      # → оприходование
    - production.completed      # → оприходование готовой продукции

# ─── UI Extensions ───────────────────────────────────────────────────────────
ui_extensions:
  provides:                     # Что этот модуль добавляет в другие модули
    - slot: product.card.stock_widget
      component: ProductStockWidget
      requires_entitlement: inventory.enabled

    - slot: order.card.stock_status
      component: OrderStockStatus
      requires_entitlement: inventory.enabled

# ─── Background Jobs ─────────────────────────────────────────────────────────
jobs:
  - id: inventory.low_stock_check
    schedule: '0 8 * * *'         # Каждый день в 8:00
    handler: LowStockCheckJob

  - id: inventory.sync_costs
    schedule: '0 2 * * *'
    handler: SyncAverageCostJob

# ─── Feature Flags ────────────────────────────────────────────────────────────
feature_flags:
  - inventory.barcode_scanner_v2    # Новый сканер (в разработке)
  - inventory.ai_demand_forecast    # AI прогнозирование (beta)

# ─── Module Catalog UI ────────────────────────────────────────────────────────
catalog:
  description: Управление складскими остатками, движениями товаров и инвентаризацией
  icon: warehouse
  screenshots: []
  tags: [inventory, warehouse, stock]
  trial_days: 14
```

## 3. Hard vs Optional Dependencies

### Hard Dependency (required)

Модуль **не может работать** без этой зависимости. При попытке активировать модуль без выполненных hard dependencies — система блокирует активацию с понятным сообщением.

```
Пример: POS требует product-catalog
Если product-catalog не активен:
  → POS не может быть активирован
  → Сообщение: «POS требует Product Catalog (входит в Core)»
```

### Optional Dependency (soft)

Модуль работает без этой зависимости. Если зависимость **активирована**, появляются дополнительные возможности.

```
Пример: Inventory + Procurement (optional)
Inventory без Procurement:
  → Всё работает, ручное оприходование
Inventory + Procurement:
  → Появляется: автоматическое формирование закупок при низком остатке
  → Появляется: привязка поступлений к закупочным ордерам
  → Появляется: анализ закупочных цен в отчётах склада
```

## 4. Internal Platform Capabilities vs Commercial Products

Клиент не должен видеть технические зависимости как отдельные продукты для покупки.

```
┌─────────────────────────────────────────────────────────────┐
│  INTERNAL PLATFORM CAPABILITIES                             │
│  (входят в Core, не продаются отдельно)                    │
│                                                             │
│  product-catalog   order-engine    payment-engine           │
│  customer-engine   pricing-engine  tax-engine               │
│  document-engine   audit-engine    event-bus                │
├─────────────────────────────────────────────────────────────┤
│  COMMERCIAL MODULES                                         │
│  (продаются отдельно, используют Internal Capabilities)    │
│                                                             │
│  CRM               Commerce        Inventory                │
│  POS               Finance         Production               │
│  Marketing         Analytics       Delivery                 │
└─────────────────────────────────────────────────────────────┘
```

**Правило:** Коммерческий модуль может технически зависеть от Internal Capability. Клиент **не платит** отдельно за эту зависимость — она входит в стоимость модуля.

Пример: POS зависит от `product-catalog`, `order-engine`, `payment-engine`. Клиент покупает только **POS** — всё остальное включено.

## 5. Module Activation Flow

```mermaid
sequenceDiagram
    participant Admin
    participant ModuleCatalog
    participant EntitlementEngine
    participant ModuleManager
    participant MigrationRunner
    participant EventBus
    participant Frontend

    Admin->>ModuleCatalog: Активировать Inventory
    ModuleCatalog->>EntitlementEngine: Проверить entitlement
    EntitlementEngine-->>ModuleCatalog: inventory.enabled = true
    ModuleCatalog->>ModuleManager: activate('inventory', tenantId)
    ModuleManager->>ModuleManager: Проверить hard dependencies
    ModuleManager->>MigrationRunner: Выполнить pending migrations
    MigrationRunner-->>ModuleManager: Migrations applied
    ModuleManager->>ModuleManager: Зарегистрировать permissions
    ModuleManager->>ModuleManager: Зарегистрировать routes
    ModuleManager->>ModuleManager: Зарегистрировать navigation
    ModuleManager->>ModuleManager: Зарегистрировать background jobs
    ModuleManager->>EventBus: Publish: module.activated{inventory}
    EventBus->>Frontend: Invalidate navigation cache
    Frontend->>Admin: Появился раздел «Склад» в меню
```

## 6. Module Deactivation Flow

```mermaid
sequenceDiagram
    participant Billing
    participant EntitlementEngine
    participant ModuleManager
    participant EventBus
    participant Frontend
    participant NotificationService

    Billing->>EntitlementEngine: Подписка истекла для tenant
    EntitlementEngine->>EntitlementEngine: Перевести в GracePeriod (14 дней)
    EntitlementEngine->>EventBus: Publish: entitlement.grace_period_started
    EventBus->>NotificationService: Уведомить admin о grace period
    NotificationService->>Frontend: Banner: «Подписка истекает через 14 дней»

    Note over EntitlementEngine: Через 14 дней без оплаты

    EntitlementEngine->>EntitlementEngine: Перевести в Restricted
    EntitlementEngine->>ModuleManager: restrict('inventory', tenantId)
    ModuleManager->>ModuleManager: Деактивировать write routes
    ModuleManager->>ModuleManager: Оставить read-only доступ
    ModuleManager->>EventBus: Publish: module.restricted{inventory}
    Frontend->>Frontend: Показать Read-only banner

    Note over ModuleManager: ДАННЫЕ СОХРАНЯЮТСЯ ВСЕГДА
```

### Данные никогда не удаляются автоматически

Автоматическое удаление данных при деактивации модуля — **запрещено архитектурно**.

При повторной активации:
- Все данные (склады, остатки, движения, документы) полностью доступны
- Нет необходимости в восстановлении из backup
- Модуль продолжает работу с того места, где остановился

## 7. Cross-Module Features

Когда два совместимых модуля активированы одновременно, система автоматически включает дополнительные возможности:

| Комбинация модулей | Дополнительные возможности |
|---|---|
| CRM + Commerce | В карточке клиента: история заказов, сумма покупок |
| CRM + Finance | В карточке клиента: задолженность, кредитный лимит |
| CRM + Tasks | В карточке клиента: связанные задачи |
| Commerce + Inventory | На витрине: реальные остатки, доступность |
| Inventory + Procurement | Автозаказ при низком остатке |
| Inventory + Production | Списание материалов по BOM, оприходование ГП |
| POS + CRM | Покупка привязывается к клиенту, история продаж |
| POS + Inventory | Реальное списание при продаже |
| POS + Finance | Выручка автоматически в финансах |
| Production + Procurement | Автозаявка на закупку материалов |
| Delivery + CRM | Статус доставки в карточке клиента |
| Marketing + Commerce | Промокоды, сегментация, email по брошенной корзине |

Механизм реализации — через Optional Dependencies и UI Extension Slots.

## 8. Module UI Extension Slots

Модули не имеют жёстких зависимостей друг от друга. Вместо этого используется система слотов:

```typescript
// Commerce регистрирует слот на карточке клиента
// CRM не знает о Commerce — только предоставляет слот

// В CRM-модуле (customer card layout):
<CustomerCard>
  <CustomerMainInfo />
  <UIExtensionSlot name="customer.card.sidebar_widgets" context={{ customerId }} />
  {/* ↑ Сюда другие модули могут вставлять компоненты */}
</CustomerCard>

// Commerce-модуль регистрирует виджет:
UIExtensionRegistry.register({
  slot: 'customer.card.sidebar_widgets',
  component: CustomerOrderHistoryWidget,
  requiredEntitlement: 'commerce.enabled',
  priority: 10,
});

// Inventory-модуль тоже регистрирует виджет в тот же слот:
UIExtensionRegistry.register({
  slot: 'customer.card.sidebar_widgets',
  component: CustomerWarehouseWidget,
  requiredEntitlement: 'inventory.enabled',
  priority: 20,
});
```

CRM рендерит только компоненты из активированных модулей. Нет жёстких зависимостей.

### Доступные Extension Slots

| Слот | Где | Кто использует |
|---|---|---|
| `customer.card.sidebar_widgets` | Карточка клиента | Commerce, Finance, Tasks |
| `customer.card.tabs` | Вкладки клиента | Commerce, Delivery, Marketing |
| `order.card.sidebar_widgets` | Карточка заказа | Inventory, Delivery, Finance |
| `product.card.sidebar_widgets` | Карточка товара | Inventory, Commerce |
| `deal.card.sidebar_widgets` | Карточка сделки | Tasks, Finance |
| `pos.checkout.plugins` | POS касса | Loyalty, Delivery |
| `dashboard.widgets` | Главная | Все модули |
| `navigation.main` | Меню | Все модули |
| `settings.sections` | Настройки | Все модули |

## 9. Inter-Module Events

Модули взаимодействуют через события, а не прямые вызовы:

```typescript
// Inventory слушает событие из Commerce/Order Engine:
EventBus.subscribe('order.confirmed', async (event: OrderConfirmedEvent) => {
  // Зарезервировать товары
  await inventoryService.reserveStock(event.orderId, event.items);
});

// CRM слушает то же событие:
EventBus.subscribe('order.confirmed', async (event: OrderConfirmedEvent) => {
  // Обновить историю клиента
  await crmService.recordPurchase(event.customerId, event.orderId);
});

// Analytics слушает оба:
EventBus.subscribe('order.confirmed', async (event: OrderConfirmedEvent) => {
  await analyticsService.trackEvent('order_confirmed', event);
});
```

**Принцип:** модуль не знает, кто подписан на его события. Слабая связность.

## 10. Dependency Graph — Правила

1. **Ациклический (DAG)** — запрещены циклические зависимости
2. **Core** — единственный корень, не имеет зависимостей кроме платформенной runtime
3. **Internal Capabilities** — могут иметь зависимость только от Core
4. **Commercial Modules** — могут зависеть от Core + Internal Capabilities + других Commercial Modules
5. **Максимальная глубина** зависимостей: 3 уровня

Проверка при регистрации манифеста:
```typescript
ModuleRegistry.register(manifest);
// → Проверяет: нет циклов
// → Проверяет: все required зависимости существуют
// → Проверяет: глубина ≤ 3
```
