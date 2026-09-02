# Business Platform — Roadmap

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Принципы

- Один релиз подтверждает законченный бизнес-процесс.
- Следующий горизонт открывается только после stage gate предыдущего.
- Документ подсистемы означает обязательство реализовать её, но не обещание срока. Очерёдность определяет этот roadmap, а не номер документа.
- Точные даты появляются после discovery и пересматриваются по фактической velocity.

Статус `Pilot 1: Deferred` в документах целевой архитектуры означает «ждёт своего горизонта», а не «под вопросом». Полная классификация — `DOCUMENT-MAP.md`.

## 2. Delivery roadmap

```mermaid
flowchart LR
    A["Discovery: users, contracts, UX"] --> B["Foundation: tenant, auth, RBAC, audit, events"]
    B --> C["Increment A: CRM to Won Deal"]
    C --> D["Increment B: Order and Stock Reservation"]
    D --> E["Increment C: Payment, Shipment and Ledgers"]
    E --> F["Hardening: security, performance, restore"]
    F --> G["8-week Pilot"]
    G --> H{"Scale / Iterate / Stop"}
```

| Этап | Ориентир | Результат |
|---|---:|---|
| Discovery | 2–3 недели | design partners, scope, OpenAPI skeleton, UX/state machines |
| Foundation | 4–6 недель | Core platform, semantic Light theme/UI shell и доказанная tenant isolation |
| Increment A | 4–6 недель | BF-01 до Won Deal |
| Increment B | 5–7 недель | Order, receipt, reservation и shortage handling |
| Increment C | 4–6 недель | payment, shipment, returns и ledgers |
| Hardening | 3–4 недели | production-readiness gates |
| Pilot | 8 недель | данные использования и решение о масштабировании |

Ориентир до пилота: **22–32 недели** после старта discovery для одной кросс-функциональной команды. Это диапазон планирования, а не фиксированный deadline.

## 3. Горизонты развития

### Horizon 0 — Pilot 1

Core, CRM Lite, Catalog/Orders, Inventory Lite, Finance Lite, REST/OpenAPI и web admin.

### Horizon 1 — Подтверждение операционного цикла

Выбирается по данным пилота:

- Procurement Lite;
- интеграция с внешней storefront/CMS;
- Automation Lite;
- стандартные dashboards;
- дополнительные payment/accounting connectors.

### Horizon 2 — Каналы продаж и операции

- собственный CMS/Page Builder при доказанной необходимости;
- POS и fiscal adapters для выбранной страны;
- Delivery и Marketing;
- **AI Gateway (BYOAI)** как платформенная основа и **AI Business Team** (Бизнес-аналитик и Бизнес-маркетолог) для модуля Marketing (`100-AI-GATEWAY`, `101-AI-AGENT-FRAMEWORK`, `102-AI-BUSINESS-TEAM`);
- advanced Finance/Analytics.

### Horizon 3 — Экосистема

- Module SDK и Marketplace;
- desktop/mobile/offline clients;
- расширение AI-агентов на другие модули, Provider Plugins и External Agent Runtimes;
- CRM-слои и модули (ADR-017): Approval Engine, Process Designer, Customer 360/Entity Timeline, Unified Inbox, Service Desk, Entity/Module Builder, Sales Intelligence (`103`–`108`);
- Collaboration, Drive, Calendar и Mail;
- Document Intelligence/OCR.

### Horizon 4 — Регулируемые и edge-модули

- Tax Packs/Tax Engine;
- Access Control/Attendance/Biometrics;
- Local Nodes и distributed deployments.

## 4. Условия перехода

| Переход | Условие |
|---|---|
| Discovery → Build | подтверждены BF-01/BF-02, контракты, RBAC и ERD |
| Build → Pilot | AC-001–AC-009 выполнены |
| Pilot → Horizon 1 | AC-010 и продуктовые метрики дают положительный сигнал |
| Horizon 1 → 2 | доказан спрос, есть владелец и бюджет конкретного канала |
| Horizon 2 → 3/4 | стабильны core domains, API compatibility и operations |

## 5. Отменённое допущение исходной версии

Последовательный план на 164 недели больше не используется как delivery commitment. Долгосрочные модули остаются архитектурным резервом и приоритизируются только по данным рынка и эксплуатации.
