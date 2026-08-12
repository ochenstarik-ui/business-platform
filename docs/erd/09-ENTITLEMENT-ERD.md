# ERD 09 — Entitlement & Licensing

> **Связанные документы:** [53-ENTITLEMENT-ENGINE](../53-ENTITLEMENT-ENGINE.md) · [55-MODULE-MONETIZATION](../55-MODULE-MONETIZATION.md)

## ERD: Monetization & Entitlements

```mermaid
erDiagram
    commercial_modules ||--o{ module_dependencies : "has dependencies"
    commercial_modules ||--o{ product_plans : "offers"
    commercial_modules ||--o{ trials : "has"
    
    product_plans ||--o{ plan_features : "includes"
    product_plans ||--o{ bundle_items : "included in"
    product_plans ||--o{ subscription_items : "purchased via"
    product_plans ||--o{ trials : "trialed via"
    
    add_ons ||--o{ subscription_items : "purchased via"
    
    bundles ||--o{ bundle_items : "contains"
    bundles ||--o{ subscription_items : "purchased via"
    
    subscriptions ||--o{ subscription_items : "contains"
    subscriptions ||--o{ entitlements : "grants"
    subscriptions ||--o{ trials : "converted from"
    
    tenant ||--o{ subscriptions : "owns"
    tenant ||--o{ entitlements : "has"
    tenant ||--o{ usage_counters : "tracks"
    tenant ||--o{ trials : "starts"
    tenant ||--o{ license_snapshots : "holds"

    commercial_modules {
        VARCHAR(100) id PK
        VARCHAR(200) name
        TEXT description
        VARCHAR(50) icon
        VARCHAR(20) version
        TEXT manifest_yaml
        BOOLEAN is_active
        TIMESTAMPTZ created_at
    }

    module_dependencies {
        ULID id PK
        VARCHAR(100) module_id FK
        VARCHAR(100) depends_on_module_id FK
        VARCHAR(20) dependency_type
    }

    product_plans {
        ULID id PK
        VARCHAR(100) module_id FK
        VARCHAR(100) plan_key
        VARCHAR(200) name
        TEXT description
        VARCHAR(20) billing_period
        BIGINT price_amount
        VARCHAR(3) price_currency
        INTEGER trial_days
        BOOLEAN is_active
        TIMESTAMPTZ created_at
    }

    plan_features {
        ULID id PK
        ULID plan_id FK
        VARCHAR(200) feature_key
        BIGINT limit_value
        TIMESTAMPTZ created_at
    }

    add_ons {
        ULID id PK
        VARCHAR(100) addon_key
        VARCHAR(200) name
        TEXT description
        BIGINT price_amount
        VARCHAR(3) price_currency
        VARCHAR(20) billing_period
        BOOLEAN is_active
        TIMESTAMPTZ created_at
    }

    bundles {
        ULID id PK
        VARCHAR(100) bundle_key
        VARCHAR(200) name
        TEXT description
        BIGINT price_amount
        VARCHAR(3) price_currency
        VARCHAR(20) billing_period
        BOOLEAN is_active
        TIMESTAMPTZ created_at
    }

    bundle_items {
        ULID id PK
        ULID bundle_id FK
        ULID plan_id FK
        TIMESTAMPTZ created_at
    }

    subscriptions {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(20) status
        VARCHAR(50) billing_provider
        VARCHAR(200) billing_provider_id
        TIMESTAMPTZ trial_ends_at
        TIMESTAMPTZ current_period_start
        TIMESTAMPTZ current_period_end
        TIMESTAMPTZ grace_period_ends_at
        TIMESTAMPTZ cancelled_at
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    subscription_items {
        ULID id PK
        ULID subscription_id FK
        VARCHAR(20) item_type
        ULID plan_id FK
        ULID addon_id FK
        ULID bundle_id FK
        INTEGER quantity
        VARCHAR(20) status
        TIMESTAMPTZ starts_at
        TIMESTAMPTZ ends_at
        TIMESTAMPTZ created_at
    }

    entitlements {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(200) capability_key
        BOOLEAN is_granted
        BIGINT limit_value
        VARCHAR(20) source_type
        ULID source_id
        TIMESTAMPTZ valid_from
        TIMESTAMPTZ valid_until
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    usage_counters {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(200) counter_key
        BIGINT current_value
        TIMESTAMPTZ period_start
        TIMESTAMPTZ period_end
        TIMESTAMPTZ updated_at
    }

    trials {
        ULID id PK
        ULID tenant_id FK
        VARCHAR(100) module_id FK
        ULID plan_id FK
        VARCHAR(20) status
        TIMESTAMPTZ starts_at
        TIMESTAMPTZ ends_at
        TIMESTAMPTZ converted_at
        ULID converted_to_subscription_id FK
        TIMESTAMPTZ created_at
    }

    license_snapshots {
        ULID id PK
        ULID tenant_id FK
        JSONB snapshot_data
        TEXT signature
        TIMESTAMPTZ issued_at
        TIMESTAMPTZ valid_until
        INTEGER grace_period_days
        VARCHAR(20) deployment_type
        TIMESTAMPTZ created_at
    }
```

## 1. Как работает поток от подписки к entitlement (step by step)

Процесс конвертации покупки или подписки в фактические права доступа (entitlements) разделён на два основных слоя: биллинг и авторизацию возможностей.

1. **Создание подписки:** Пользователь приобретает тарифный план (например, CRM Pro) через биллинговую систему (например, Stripe).
2. **Вебхук от биллинга:** Stripe отправляет вебхук об успешной оплате, что приводит к созданию или обновлению записи в таблице `subscriptions` и `subscription_items`.
3. **Генерация Entitlements:** Асинхронный процесс (Entitlement Sync Job) анализирует `subscription_items`. Для каждого приобретённого плана:
   - Ищет все связанные `plan_features` через `product_plans`.
   - Если это `bundle`, разворачивает его через `bundle_items` и достаёт фичи всех включённых планов.
   - Если есть `add_ons`, добавляет дополнительные лимиты или фичи.
4. **Обновление таблицы entitlements:** Entitlement Engine атомарно (в транзакции) очищает старые или неактуальные entitlements, происходящие от этой подписки (по `source_id`), и вставляет новые строки в `entitlements`.
5. **Инвалидация кэша:** Для обеспечения высокой производительности права доступа кэшируются в Redis. При обновлении БД кэш текущего тенанта сбрасывается или обновляется.

## 2. Как проверяется capability (pseudocode)

Проверка прав на использование модуля или фичи (Entitlement Check) работает максимально быстро, так как опирается на кэш и денормализованную таблицу `entitlements`. Проверка происходит при вызове API или рендеринге UI.

```typescript
async function checkEntitlement(tenantId: string, capabilityKey: string, requireLimit: number = 1): Promise<boolean> {
  // 1. Попытка загрузить кэш из Redis
  let entitlements = await redis.get(`entitlements:${tenantId}`);
  let counters = await redis.get(`usage:${tenantId}`);
  
  if (!entitlements) {
    // 2. Если кэша нет, берём из БД и кэшируем
    entitlements = await db.entitlements.findMany({ where: { tenantId } });
    await redis.set(`entitlements:${tenantId}`, entitlements);
  }
  
  // 3. Проверяем, есть ли такой capability_key вообще
  const capability = entitlements.find(e => e.capabilityKey === capabilityKey);
  
  // Если фича не выдана или истёк срок её действия, возвращаем false
  if (!capability || !capability.isGranted) return false;
  if (capability.validUntil && capability.validUntil < new Date()) return false;
  
  // 4. Если лимит не установлен (null), доступ не ограничен
  if (capability.limitValue === null) return true;
  
  // 5. Проверка лимитов использования по счётчикам
  const currentUsage = counters[capabilityKey] || 0;
  return (currentUsage + requireLimit) <= capability.limitValue;
}
```

## 3. Как работает license snapshot для on-premise

Для on-premise инсталляций, где платформа не имеет постоянного доступа к интернету и центральному биллингу SaaS, применяется модель Snapshot-based Licensing.

1. **Генерация лицензии (Cloud-side):** В облачном личном кабинете клиент генерирует файл лицензии для своего on-premise инстанса. Платформа собирает все активные entitlements тенанта, пакует их в JSON и подписывает закрытым RSA-ключом (RSA-SHA256).
2. **Загрузка лицензии (On-premise-side):** Файл лицензии загружается в Business Platform через интерфейс администратора.
3. **Валидация подписи:** Платформа проверяет JSON с помощью вшитого публичного RSA-ключа. Если подпись валидна, данные считаются доверенными.
4. **Сохранение в `license_snapshots`:** Валидный JSON сохраняется в базу данных.
5. **Применение Entitlements:** Внутренний Job читает `snapshot_data`, извлекает оттуда массив прав и обновляет локальную таблицу `entitlements` с указанием `source_type = 'manual'`.
6. **Air-gap Validation:** Фоновый процесс регулярно проверяет срок действия лицензии (`valid_until`). При истечении срока даётся период ожидания (`grace_period_days`). Если лицензия не обновлена, связанные entitlements деактивируются.

## 4. Индексы для production производительности

Так как `entitlements` и `usage_counters` будут читаться очень часто (при каждом критическом действии), нужны правильные индексы.

```sql
-- Быстрый поиск всех прав тенанта (используется при прогреве кэша)
CREATE INDEX idx_entitlements_tenant_id ON entitlements (tenant_id);

-- Уникальность и быстрый поиск конкретной фичи для тенанта
CREATE UNIQUE INDEX idx_entitlements_tenant_capability 
ON entitlements (tenant_id, capability_key) 
WHERE valid_until IS NULL OR valid_until > NOW();

-- Быстрый поиск счётчиков
CREATE INDEX idx_usage_counters_tenant ON usage_counters (tenant_id);

-- Для фоновых джобов очистки/инвалидации
CREATE INDEX idx_entitlements_valid_until ON entitlements (valid_until) WHERE valid_until IS NOT NULL;
CREATE INDEX idx_subscriptions_status ON subscriptions (status, current_period_end);
```

## 5. Примеры данных для тенанта с CRM Pro + Inventory

Предположим, Tenant A приобрел CRM Pro и Inventory Standard.

**Таблица `product_plans` (Справочник):**
* `plan_key`: 'crm_pro', `name`: 'CRM Pro'
* `plan_key`: 'inventory_standard', `name`: 'Inventory Standard'

**Таблица `plan_features` (Справочник):**
* `crm_pro` -> 'crm.enabled' (limit: null)
* `crm_pro` -> 'crm.pipelines.max' (limit: null)
* `crm_pro` -> 'crm.users.max' (limit: 50)
* `inventory_standard` -> 'inventory.enabled' (limit: null)
* `inventory_standard` -> 'inventory.warehouses.max' (limit: 3)

**Таблица `subscriptions`:**
* `id`: 'sub_123', `tenant_id`: 'tenant_A', `status`: 'active'

**Таблица `subscription_items`:**
* `id`: 'item_1', `subscription_id`: 'sub_123', `plan_id`: 'crm_pro'
* `id`: 'item_2', `subscription_id`: 'sub_123', `plan_id`: 'inventory_standard'

**Таблица `entitlements` (То, что использует система):**

| tenant_id | capability_key | is_granted | limit_value | source_type | source_id |
|---|---|---|---|---|---|
| tenant_A | `crm.enabled` | true | `NULL` | subscription | item_1 |
| tenant_A | `crm.pipelines.max` | true | `NULL` | subscription | item_1 |
| tenant_A | `crm.users.max` | true | `50` | subscription | item_1 |
| tenant_A | `inventory.enabled` | true | `NULL` | subscription | item_2 |
| tenant_A | `inventory.warehouses.max`| true | `3` | subscription | item_2 |

**Таблица `usage_counters`:**

| tenant_id | counter_key | current_value |
|---|---|---|
| tenant_A | `crm.users.count` | 12 |
| tenant_A | `inventory.warehouses.count` | 2 |

Система видит, что `12 < 50` для пользователей и `2 < 3` для складов, разрешая создание новых записей.
