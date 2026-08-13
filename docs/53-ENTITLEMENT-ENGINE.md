# 53 — Entitlement Engine

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

> **Связанные документы:** [34-MODULE-SYSTEM](./34-MODULE-SYSTEM.md) · [45-LICENSING](./45-LICENSING.md) · [10-PERMISSIONS](./10-PERMISSIONS.md) · [54-MODULE-LIFECYCLE](./54-MODULE-LIFECYCLE.md) · [ERD: 09-ENTITLEMENT-ERD](./erd/09-ENTITLEMENT-ERD.md)

## 1. Назначение

Entitlement Engine — это инфраструктурный сервис Business Platform, который отвечает на единственный вопрос:

> **«Имеет ли tenant право использовать capability X прямо сейчас?»**

Entitlement Engine **не является** billing-системой, payment-шлюзом или системой прав пользователей. Он только проверяет коммерческие права организации.

### Почему не `if license == premium`

Простая проверка типа `if (license.type === 'premium')` приводит к:
- Рассыпанным проверкам по всему коду
- Невозможности гибкого ценообразования
- Трудностям при добавлении новых тарифов
- Смешению коммерческих прав с правами пользователей

Entitlement Engine централизует все такие проверки.

## 2. Три уровня доступа

Бизнес-платформа разделяет три принципиально разных механизма:

```
┌──────────────────────────────────────────────────────────────┐
│  FEATURE FLAG           — технический rollout разработчика   │
│  «Функция включена в этой среде?»                            │
│  Управляет: DevOps / Feature Flag Service                    │
├──────────────────────────────────────────────────────────────┤
│  ENTITLEMENT            — коммерческое право организации     │
│  «Организация купила этот модуль/функцию?»                   │
│  Управляет: Entitlement Engine / Billing                     │
├──────────────────────────────────────────────────────────────┤
│  PERMISSION             — право конкретного пользователя     │
│  «Этот сотрудник имеет доступ?»                              │
│  Управляет: Permission System (RBAC/ABAC)                    │
└──────────────────────────────────────────────────────────────┘
```

Доступ разрешён только если **все три уровня** дают `true`:

```typescript
// Правильный порядок проверок
const featureEnabled = await FeatureFlagService.isEnabled('inventory.stock.write');
const hasEntitlement = await EntitlementService.allows(tenantId, 'inventory.stock.write');
const hasPermission = await PermissionService.can(userId, 'inventory:stock:write');

if (!featureEnabled) throw new FeatureNotAvailableError();
if (!hasEntitlement) throw new EntitlementError('inventory not activated');
if (!hasPermission) throw new PermissionError();
```

### Почему нельзя смешивать

| Уровень | Субъект | Кто управляет | Пример |
|---|---|---|---|
| Feature Flag | Функция в коде | DevOps | Gradual rollout, kill switch |
| Entitlement | Tenant/Организация | Billing/Admin | CRM куплен |
| Permission | Пользователь | Tenant Admin | Менеджер видит сделки |

## 3. EntitlementService — API

```typescript
interface EntitlementService {
  // Проверить одно право
  allows(tenantId: string, capability: string): Promise<boolean>;

  // Получить все entitlements тенанта (кэшировано)
  getEntitlements(tenantId: string): Promise<TenantEntitlements>;

  // Проверить лимит
  checkLimit(tenantId: string, limitKey: string): Promise<LimitCheckResult>;

  // Получить значение лимита
  getLimit(tenantId: string, limitKey: string): Promise<number | null>;

  // Инкрементировать счётчик использования
  incrementUsage(tenantId: string, counterKey: string, delta?: number): Promise<void>;

  // Получить текущее использование
  getUsage(tenantId: string, counterKey: string): Promise<UsageInfo>;

  // Проверить, активен ли модуль
  isModuleActive(tenantId: string, moduleId: string): Promise<ModuleStatus>;

  // Invalidate cache (при изменении подписки)
  invalidateCache(tenantId: string): Promise<void>;
}

interface TenantEntitlements {
  tenantId: string;
  modules: Record<string, ModuleEntitlement>;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  expiresAt: Date;
  isInGracePeriod: boolean;
  gracePeriodEndsAt?: Date;
}

interface ModuleEntitlement {
  moduleId: string;
  status: 'active' | 'grace_period' | 'restricted' | 'disabled' | 'trial';
  trialEndsAt?: Date;
  subscriptionEndsAt?: Date;
  gracePeriodEndsAt?: Date;
}

interface LimitCheckResult {
  allowed: boolean;
  current: number;
  max: number | null; // null = unlimited
  remaining: number | null;
}
```

## 4. Tenant-Level Activation

Один deployment Business Platform поддерживает разные наборы модулей для разных tenants.

```
Tenant A (Розничная сеть):
  crm.enabled         = true   (active)
  inventory.enabled   = true   (active)
  pos.enabled         = true   (active, 3 terminals)
  finance.enabled     = true   (active)
  cms.enabled         = false
  commerce.enabled    = false

Tenant B (Digital агентство):
  crm.enabled         = true   (active)
  cms.enabled         = true   (active)
  commerce.enabled    = true   (active)
  inventory.enabled   = false
  pos.enabled         = false
```

Entitlement Engine возвращает различные результаты для одного и того же capability в зависимости от tenantId.

## 5. Иерархия entitlements

```
Subscription
├── SubscriptionItem: CRM Pro
│   ├── Module Entitlement: crm.enabled = true
│   ├── Feature Entitlement: crm.automation = true
│   ├── Feature Entitlement: crm.custom_entities = true
│   ├── Feature Entitlement: crm.advanced_reports = true
│   └── Limit: crm.users.max = 25
├── SubscriptionItem: Inventory
│   ├── Module Entitlement: inventory.enabled = true
│   ├── Feature Entitlement: inventory.multi_warehouse = true
│   └── Limit: inventory.warehouses.max = 5
└── Add-on: Advanced Analytics
    ├── Feature Entitlement: analytics.advanced = true
    └── Feature Entitlement: analytics.ai_insights = true
```

## 6. Feature Entitlements (внутри модуля)

Монетизация работает не বুলেট только на уровне целого модуля — внутри модуля могут быть тарифные уровни:

### Пример CRM

| Feature Key | CRM Basic | CRM Pro |
|---|---|---|
| `crm.enabled` | ✅ | ✅ |
| `crm.leads` | ✅ | ✅ |
| `crm.deals` | ✅ | ✅ |
| `crm.pipelines` | 1 pipeline | Unlimited |
| `crm.automation` | ❌ | ✅ |
| `crm.custom_entities` | ❌ | ✅ |
| `crm.advanced_reports` | ❌ | ✅ |
| `crm.field_permissions` | ❌ | ✅ |
| `crm.users.max` | 5 | 50 |

### Проверка в коде

```typescript
// В CRM-модуле, перед созданием automation:
const canUseAutomation = await EntitlementService.allows(tenantId, 'crm.automation');
if (!canUseAutomation) {
  throw new EntitlementError({
    capability: 'crm.automation',
    upgradeHint: 'Upgrade to CRM Pro to use Automations',
    upgradeUrl: '/settings/modules/crm/upgrade',
  });
}
```

## 7. Usage Limits

```typescript
// Перед созданием нового склада:
const limitCheck = await EntitlementService.checkLimit(tenantId, 'inventory.warehouses.max');
if (!limitCheck.allowed) {
  throw new LimitExceededError({
    limitKey: 'inventory.warehouses.max',
    current: limitCheck.current,    // 3
    max: limitCheck.max,            // 3
    upgradeHint: 'Add more warehouses by upgrading your plan',
  });
}

// После успешного создания:
await EntitlementService.incrementUsage(tenantId, 'inventory.warehouses.count', 1);
```

### Поддерживаемые лимиты

| Ключ | Описание |
|---|---|
| `platform.users.max` | Максимум пользователей |
| `platform.storage_gb.max` | Максимум хранилища (GB) |
| `platform.api_requests.monthly` | API запросов в месяц |
| `crm.users.max` | Пользователей в CRM |
| `crm.custom_entities.max` | Кастомных сущностей |
| `crm.pipelines.max` | Пайплайнов продаж |
| `inventory.warehouses.max` | Складов |
| `pos.terminals.max` | Касс |
| `cms.websites.max` | Сайтов |
| `automation.executions.monthly` | Выполнений автоматизаций в месяц |
| `notifications.emails.monthly` | Email-уведомлений в месяц |
| `analytics.reports.max` | Сохранённых отчётов |

## 8. Module Status Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Trial: Activate Trial
    [*] --> Active: Purchase
    Trial --> Active: Convert to paid
    Trial --> Disabled: Trial expired
    Active --> GracePeriod: Payment failed / subscription expired
    GracePeriod --> Active: Payment recovered
    GracePeriod --> Restricted: Grace period ended
    Restricted --> Active: Reactivate
    Restricted --> Disabled: Manual disable
    Disabled --> Active: Reactivate
    Disabled --> [*]
```

### Поведение в каждом статусе

| Статус | Write | Read | Data | UI |
|---|---|---|---|---|
| **Active** | ✅ | ✅ | ✅ | Полный доступ |
| **Trial** | ✅ | ✅ | ✅ | Полный доступ + Trial badge |
| **Grace Period** | ✅ | ✅ | ✅ | Warning banner (осталось N дней) |
| **Restricted** | ❌ | ✅ | ✅ | Read-only режим, export доступен |
| **Disabled** | ❌ | ❌ | ✅ | Модуль не виден, данные сохранены |

> **Важно:** данные никогда не удаляются автоматически при отключении модуля.

### Grace Period

- Длительность: 14 дней (настраивается в Billing Config)
- В этот период всё работает без изменений
- Уведомления отправляются на 1-й, 7-й, 13-й день
- Попытка продления происходит автоматически

### Restricted (Read-only)

После окончания grace period модуль переходит в Restricted:
- Пользователь может просматривать существующие данные
- Пользователь может экспортировать данные
- Создание, редактирование, удаление — заблокировано
- При попытке записи — информативное сообщение с кнопкой «Возобновить подписку»

## 9. Billing отдельно от модулей

Каждый модуль работает через единственный интерфейс:

```typescript
// ✅ Правильно — модуль спрашивает только EntitlementService
class InventoryService {
  async createWarehouse(tenantId: string, data: CreateWarehouseDto) {
    const check = await this.entitlements.checkLimit(tenantId, 'inventory.warehouses.max');
    if (!check.allowed) throw new LimitExceededError(check);
    // ... создание склада
  }
}

// ❌ Неправильно — прямая работа с платёжной системой
class InventoryService {
  async createWarehouse(tenantId: string, data: CreateWarehouseDto) {
    const subscription = await this.stripe.getSubscription(tenantId); // WRONG!
    // ...
  }
}
```

Billing Service обновляет entitlements при изменении подписки, инвалидирует кэш. Модули этого не знают.

## 10. Entitlement Caching

Entitlements кэшируются на уровне тенанта:

```
Cache Key: entitlements:{tenantId}
TTL: 5 минут (настраивается)
Store: Redis
```

**Инвалидация:**
- При покупке/отмене модуля
- При изменении подписки
- При ручной активации/деактивации через Admin
- Принудительно: `EntitlementService.invalidateCache(tenantId)`

**При недоступности Redis:**
- Fallback на локальный in-memory cache с TTL 60 секунд
- При полной недоступности: fail-open для существующих активных модулей (graceful degradation)

## 11. Backend проверка (Security)

Frontend использует entitlements **только для UX** (скрыть меню, показать upgrade-блок). Backend всегда проверяет самостоятельно:

```typescript
// Middleware: проверяется на каждом защищённом endpoint
@UseGuards(EntitlementGuard('inventory.stock.write'))
async createStockMovement(@Tenant() tenantId: string, @Body() dto: CreateMovementDto) {
  // EntitlementGuard уже проверил — можно работать
  return this.inventoryService.createMovement(tenantId, dto);
}
```

Нельзя обойти entitlement проверку, просто вызвав API напрямую.

## 12. SaaS vs On-Premise

### SaaS

```
Billing Service (central)
  → Обновляет Entitlements в БД
  → Инвалидирует Redis кэш
  → Модули спрашивают EntitlementService (Redis + DB)
```

### On-Premise

```
License Server (customer's network) или License File
  → Подписанный JSON документ с entitlements и сроком действия
  → EntitlementService читает из локального License Store
  → Периодическая онлайн-проверка (раз в 24 часа)
  → Grace period при недоступности License Server
```

### License Snapshot (On-Premise & Offline)

```json
{
  "tenantId": "tenant_01J5A3...",
  "issuedAt": "2026-08-12T00:00:00Z",
  "validUntil": "2026-09-12T00:00:00Z",
  "gracePeriodDays": 7,
  "modules": {
    "crm": { "status": "active", "features": ["crm.automation"] },
    "inventory": { "status": "active" },
    "pos": { "status": "active", "limits": { "pos.terminals.max": 3 } }
  },
  "signature": "RSA-SHA256:eyJhbGci..."
}
```

Подпись проверяется локально публичным ключом Business Platform. Документ не может быть подделан без приватного ключа.

### Offline Resilience (POS-critical)

Для POS-касс временный сбой License Server **не останавливает работу**:

1. Локальный кэш License Snapshot (TTL: 24 часа)
2. При истечении TTL: grace period 7 дней
3. Предупреждение администратору о проблеме с License Server
4. POS продолжает принимать платежи
5. При восстановлении соединения: синхронизация

```typescript
async function checkEntitlementOfflineReady(tenantId: string, capability: string): Promise<boolean> {
  try {
    return await EntitlementService.allows(tenantId, capability);
  } catch (NetworkError) {
    const snapshot = await LicenseSnapshotStore.get(tenantId);
    if (snapshot && snapshot.isValid()) {
      return snapshot.allows(capability);
    }
    // Если снимок устарел > gracePeriodDays — запретить
    return false;
  }
}
```

## 13. Entitlement Events

Entitlement Engine публикует события:

```
entitlement.module_activated      — модуль активирован для tenant
entitlement.module_deactivated    — модуль деактивирован
entitlement.grace_period_started  — начался grace period
entitlement.grace_period_warning  — предупреждение (осталось N дней)
entitlement.grace_period_ended    — grace period закончился
entitlement.limit_approaching     — использовано 80% лимита
entitlement.limit_exceeded        — лимит превышен (попытка)
entitlement.trial_started         — trial начался
entitlement.trial_ending_soon     — trial заканчивается (предупреждение)
entitlement.trial_expired         — trial закончился
entitlement.subscription_renewed  — подписка продлена
entitlement.snapshot_updated      — license snapshot обновлён (on-premise)
```

## 14. Upgrade Flow (UX)

При `EntitlementError` frontend показывает:

```
┌─────────────────────────────────────────────────────┐
│  🔒 Эта функция недоступна в вашем плане            │
│                                                     │
│  «Автоматизации» доступны в CRM Pro                │
│                                                     │
│  CRM Pro включает:                                  │
│  ✓ Неограниченные автоматизации                    │
│  ✓ Кастомные сущности                              │
│  ✓ Расширенные отчёты                              │
│                                                     │
│  [Попробовать 14 дней бесплатно]  [Узнать больше]  │
└─────────────────────────────────────────────────────┘
```
