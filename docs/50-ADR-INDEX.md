# Architecture Decision Records (ADR) Index

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

| ADR | Фактическое решение | Status | Файл |
|---|---|---|---|
| ADR-001 | PostgreSQL как основная реляционная БД | Accepted | [ADR-001](adr/ADR-001-database.md) |
| ADR-002 | Shared database/shared schema + tenant_id/RLS | Accepted | [ADR-002](adr/ADR-002-multitenancy.md) |
| ADR-003 | JSONB для custom fields | Accepted | [ADR-003](adr/ADR-003-custom-fields-storage.md) |
| ADR-004 | Transactional Outbox + BullMQ | Accepted | [ADR-004](adr/ADR-004-event-system.md) |
| ADR-005 | REST v1; GraphQL только возможный будущий BFF | Accepted | [ADR-005](adr/ADR-005-api-style.md) |
| ADR-006 | React + TypeScript | Accepted | [ADR-006](adr/ADR-006-frontend-framework.md) |
| ADR-007 | Modular Monolith | Accepted | [ADR-007](adr/ADR-007-architecture-style.md) |
| ADR-008 | Unified Configuration Engine | Accepted | [ADR-008](adr/ADR-008-configuration-engine.md) |
| ADR-009 | Entitlement Engine | Accepted, post-pilot | [ADR-009](adr/ADR-009-entitlement-architecture.md) |
| ADR-010 | Tauri desktop runtime | Accepted, future horizon | [ADR-010](adr/ADR-010-desktop-runtime.md) |
| ADR-011 | Flutter mobile framework | Accepted, future horizon | [ADR-011](adr/ADR-011-mobile-framework.md) |
| ADR-012 | Hybrid Document Intelligence/OCR pipeline | Accepted, future horizon | [ADR-012](adr/ADR-012-document-intelligence.md) |
| ADR-013 | Changesets + Sync Cursor | Accepted, future horizon | [ADR-013](adr/ADR-013-sync-strategy.md) |
| ADR-014 | Light Green/Gold/Graphite/Beige design and brand baseline | Accepted | [ADR-014](adr/ADR-014-design-brand-baseline.md) |
| ADR-015 | Unified Hardware Integration Framework | Accepted, future horizon | [ADR-015](adr/ADR-015-hardware-integration-framework.md) |
| ADR-016 | Провайдер-независимый AI Gateway + BYOAI | Accepted, future horizon | [ADR-016](adr/ADR-016-ai-gateway-byoai.md) |
| ADR-017 | Зрелые CRM-механики как общие платформенные слои | Accepted, future horizon | [ADR-017](adr/ADR-017-crm-platform-layers.md) |
| ADR-018 | Код и спецификация в одном репозитории (монорепо) | Accepted | [ADR-018](adr/ADR-018-code-repository-strategy.md) |

## Применимость к Pilot 1

ADR-001–ADR-008, ADR-014 и ADR-018 непосредственно определяют baseline Pilot 1 (ADR-018 — размещение кода). ADR-009–ADR-013, ADR-015, ADR-016 и ADR-017 сохраняют Target Architecture решения, но не расширяют scope пилота и не требуют реализации до отдельного stage gate.

## Правило ведения ADR

Номер, title и status в этом индексе должны совпадать с файлом ADR. Новое решение получает отдельный ADR; изменение Accepted решения оформляется новым ADR со ссылкой `Supersedes`.
