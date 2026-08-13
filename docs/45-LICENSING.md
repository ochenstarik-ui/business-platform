# 45 — Licensing Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

> **Связанные документы:** [03-ARCHITECTURE-OVERVIEW](./03-ARCHITECTURE-OVERVIEW.md) · [08-MULTITENANCY](./08-MULTITENANCY.md) · [34-MODULE-SYSTEM](./34-MODULE-SYSTEM.md)

---

## 1. Принципы лицензирования

**Ключевой принцип:** бизнес-логика не знает ничего о лицензировании.

Лицензирование — это инфраструктурный слой, который проверяет допустимость операции **до** её исполнения. Проверки лицензии не должны быть рассыпаны по коду модулей.

```
┌─────────────────────────────────────────┐
│             API Request                 │
│                                         │
│  1. Auth Middleware (кто?)              │
│  2. Tenant Middleware (чья org?)        │
│  3. License Middleware (разрешено?)     │  ← здесь
│  4. Permission Middleware (есть права?) │
│  5. Business Logic                      │
└─────────────────────────────────────────┘
```

---

## 2. LicenseService

Централизованный сервис. Все остальные сервисы обращаются только к нему.

```typescript
interface LicenseService {
  // Получить entitlements тенанта
  getEntitlements(tenantId: string): Promise<TenantEntitlements>;
  
  // Проверить, доступен ли модуль
  isModuleEnabled(tenantId: string, moduleId: string): Promise<boolean>;
  
  // Проверить, доступна ли фича
  isFeatureEnabled(tenantId: string, featureKey: string): Promise<boolean>;
  
  // Проверить лимит
  checkQuota(tenantId: string, quotaKey: QuotaKey, currentUsage: number): Promise<QuotaResult>;
  
  // Получить лимит
  getLimit(tenantId: string, limitKey: LimitKey): Promise<number>;
}

interface TenantEntitlements {
  plan: PlanType;
  modules: string[];
  features: Record<string, boolean>;
  limits: Record<string, number>;
  expiresAt: Date | null;
  isActive: boolean;
  isTrial: boolean;
}
```

Entitlements **кешируются в Redis** с TTL 5 минут на tenant_id. Инвалидируются при изменении плана.

---

## 3. Структура лицензионного ключа (On-Premise)

JWT, подписанный private key платформы. Public key поставляется с дистрибутивом.

```json
{
  "header": {
    "alg": "EdDSA",
    "typ": "LICENSE"
  },
  "payload": {
    "iss": "business-platform.io",
    "sub": "license",
    "tenant_id": "ten_xxxx",
    "plan": "professional",
    "edition": "on-premise",
    "modules": ["crm", "commerce", "inventory", "finance", "cms", "pos"],
    "features": {
      "multi_site_cms": false,
      "white_label": false,
      "api_access": true,
      "custom_entities_limit": 50
    },
    "limits": {
      "users": 50,
      "storage_gb": 100,
      "api_calls_per_day": 100000
    },
    "issued_at": 1754956800,
    "expires_at": 1786492800
  }
}
```

Верификация — локальная (без интернета), с помощью bundled public key. Опциональная онлайн-активация для аналитики.

---

## 4. Планы (SaaS)

| Параметр | Starter | Professional | Enterprise |
|---|---|---|---|
| Пользователи | до 5 | до 50 | Без ограничений |
| Хранилище | 5 GB | 100 GB | Кастомное |
| Custom Entities | 10 | 50 | Без ограничений |
| Модули | Core, CRM, Commerce, Inventory | +Finance, CMS, POS, Delivery, Production | Все |
| API вызовов/день | 10,000 | 100,000 | Кастомное |
| CRM Builder | Базовый | Полный | Полный |
| Automation | до 10 правил | до 100 правил | Без ограничений |
| Аналитика | Базовая | Полная | Полная + BI |
| White-label | ✗ | ✗ | ✓ |
| SLA | Best effort | 99.9% | 99.95% + SLA |

---

## 5. Feature Flags & Entitlements

Feature flags — механизм для управления функциями:

- Флаги, контролируемые лицензией (entitlement flags)
- Флаги, контролируемые администратором (tenant admin flags)
- Глобальные флаги платформы (rollout флаги)

```typescript
// Использование в коде
const canUseMultiSite = await licenseService.isFeatureEnabled(
  tenantId,
  'cms.multi_site'
);

if (!canUseMultiSite) {
  throw new FeatureNotAvailableError('multi_site_cms', 'Professional plan required');
}
```

---

## 6. Квоты и лимиты

### Типы ограничений

| Тип | Поведение |
|---|---|
| **Hard limit** | Операция отклоняется (HTTP 402 / 403) |
| **Soft limit** | Операция разрешена, но показывается предупреждение |
| **Grace period** | После истечения плана — 7 дней на soft limits |

### Проверяемые квоты

- `users.count` — количество активных пользователей
- `storage.bytes` — общее хранилище
- `api.calls_per_day` — API вызовы за сутки
- `automation.rules_count` — количество automation правил
- `custom_entities.count` — количество custom entity types
- `cms.sites_count` — количество сайтов

```typescript
// Middleware при создании нового пользователя
const quota = await licenseService.checkQuota(tenantId, 'users.count', currentCount);

if (quota.exceeded) {
  throw new QuotaExceededError('users', quota.limit, quota.current);
}
```

---

## 7. Trial Period

- Длительность: **14 дней** с момента регистрации
- Доступ: **все модули и функции** максимального плана
- Без кредитной карты
- За 7, 3, 1 день до истечения — уведомления
- После истечения trial: доступен только Starter план (пока не оплатили)
- Данные сохраняются при конвертации

---

## 8. Grace Period

После истечения платного плана (просроченная оплата):
- Период: **7 дней**
- Поведение: мягкие ограничения, предупреждения
- По истечении: ограничения применяются жёстко
- Данные: сохраняются в течение 30 дней после полного истечения
- После 30 дней: данные помечаются для удаления (с предупреждением)

---

## 9. White-Label (Enterprise)

Архитектура поддерживает white-label с уровня тенанта:

```typescript
interface TenantBranding {
  tenantId: string;
  customDomain: string;           // mycompany.com
  logoUrl: string;
  faviconUrl: string;
  primaryColor: string;
  companyName: string;
  supportEmail: string;
  hidePlatformBranding: boolean;  // Enterprise only
}
```

Флаг `white_label` в лицензии включает возможность скрытия брендинга платформы.

---

## 10. Open Source компоненты

Файл `THIRD-PARTY-LICENSES.md` в корне репозитория содержит список всех OSS зависимостей с их лицензиями.

Автоматическая генерация через `license-checker` в CI/CD pipeline.

---

## 11. Лицензионный аудит

Все проверки лицензии критических операций логируются в `audit_log`:

```json
{
  "event_type": "license.quota_exceeded",
  "tenant_id": "ten_xxx",
  "actor_id": "user_yyy",
  "resource": "users",
  "detail": { "limit": 5, "current": 5, "attempted": "create_user" }
}
```

---

## 12. Архитектурная готовность

Даже если в MVP нет коммерческих планов, архитектура **уже должна поддерживать**:

- [ ] `LicenseService` с заглушкой (возвращает max entitlements)
- [ ] Feature flag систему
- [ ] Quota check middleware (с заглушечными лимитами)
- [ ] Поле `plan` и `expires_at` в таблице `tenants`
- [ ] Таблицу `tenant_entitlements` для кеширования

Это позволит включить коммерческую логику без изменения бизнес-модулей.

---

## Дополнение: Три независимых уровня доступа

Business Platform разделяет три принципиально разных механизма (см. подробнее: [53-ENTITLEMENT-ENGINE](./53-ENTITLEMENT-ENGINE.md)):

| Уровень | Субъект | Кто управляет | Не смешивать с |
|---|---|---|---|
| **Feature Flag** | Функция в коде | DevOps | Entitlement, Permission |
| **Entitlement** | Tenant / Организация | Billing + Admin | Feature Flag, Permission |
| **Permission** | Конкретный пользователь | Tenant Admin | Feature Flag, Entitlement |

Доступ разрешён только при TRUE на всех трёх уровнях.

## Дополнение: Module Deactivation — данные сохраняются

При истечении подписки или деактивации модуля:

```mermaid
stateDiagram-v2
    [*] --> Active: Activate / Purchase
    Active --> GracePeriod: Payment failed (14 days)
    GracePeriod --> Active: Payment recovered
    GracePeriod --> Restricted: Grace period ended
    Restricted --> Active: Reactivate
    Restricted --> Disabled: Manual
    Disabled --> Active: Reactivate
```

**Данные никогда не удаляются автоматически.** При повторной активации все данные доступны сразу.

## Дополнение: Полная спецификация

Полная спецификация Entitlement Engine, Usage Limits, Feature Editions, Module Manifest, Bundles, Add-ons и Monetization Matrix:

- [53-ENTITLEMENT-ENGINE.md](./53-ENTITLEMENT-ENGINE.md)
- [54-MODULE-LIFECYCLE.md](./54-MODULE-LIFECYCLE.md)
- [55-MODULE-MONETIZATION.md](./55-MODULE-MONETIZATION.md)
- [56-MODULE-CATALOG-UI.md](./56-MODULE-CATALOG-UI.md)
- [ERD: 09-ENTITLEMENT-ERD](./erd/09-ENTITLEMENT-ERD.md)
- [ADR-009](./adr/ADR-009-entitlement-architecture.md)
