# Document Map v2

Карта определяет назначение документов. При конфликте действует приоритет из корневого `README.md`.

## Нормативные документы Pilot 1

- `BUSINESS-PLATFORM-SPECIFICATION.md` — master scope и acceptance.
- `REQUIREMENTS-COVERAGE.md` — требования, контракты и проверки.
- `01-SCOPE.md`, `46-NON-FUNCTIONAL-REQUIREMENTS.md`, `47-MVP.md`, `48-ROADMAP.md`.
- `99-PILOT-1-DELIVERY-PLAN.md`.
- ADR-001–ADR-008.

## Архитектурные документы, применимые к Pilot 1

- 02–18: glossary, architecture, domain/context/data, tenancy, security, permissions, entity/event/API, integrations, files, notifications и search.
- 21–24, 29–30: Commerce, CRM, Inventory, Finance, Tasks.
- 36–43: frontend, design system, jobs, cache, observability, backup, deployment и testing.
- 51–52: configuration и field types — только в объёме, необходимом Pilot 1.
- ERD 01–05 и ADR-001–ADR-008 — reference; перед build создаётся отдельный Pilot ERD.

## Future-state reference

Следующие документы не расширяют Pilot 1:

- 19–20: CMS/Page Builder;
- 25–28: Procurement, Production, POS, Delivery;
- 31–35: Marketing, Communications, advanced Analytics, Module System, Marketplace;
- 44–45 и 53–56: updates, licensing, entitlement и monetization;
- 57–65: desktop/mobile/sync/document/offline/device architecture;
- 66–71: competitor analysis и collaboration suite;
- 72–80: banking, reconciliation, cards и tax/accounting;
- 81–85: access control, attendance и biometrics;
- 86–98: Local Node и server deployment variants;
- ADR-009–ADR-013 и ERD 08–13.

## Исторические материалы

- `49-OPEN-QUESTIONS.md` сохраняет исходные вопросы; таблица решений v2 в начале файла имеет приоритет.
- `ARCHITECTURE-REVIEW.md` содержит исходный review и addendum v2.
- `CHANGELOG-v2.md` фиксирует изменения версии.

## Правило для разработчика

Если требование найдено только в future-state документе и отсутствует в master specification/coverage matrix, оно не реализуется в Pilot 1 и оформляется как предложение изменения scope.
