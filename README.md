# Business Platform v2

Единая операционная платформа для малого и среднего бизнеса с общими данными о клиентах, товарах, заказах, оплатах и остатках.

## Статус

**Phase: Pilot 1 specification baseline.** Архитектурная база подготовлена; перед feature-разработкой обязательны discovery, OpenAPI-контракты и подтверждение сценариев с 3–5 пилотными компаниями.

Версия v2 устраняет главное противоречие исходной спецификации: долгосрочная платформа из десятков модулей больше не считается MVP. Первый пилот ограничен одной вертикалью и двумя end-to-end процессами.

## Pilot 1

**Целевая вертикаль:** малый товарный бизнес/e-commerce, 10–50 сотрудников, 1–3 склада.

**Процессы:**

1. `Contact/Company → Deal → Order`.
2. `Order → Payment → Reservation → Shipment → Finance/Stock ledgers`.

**Входит:** Core, CRM Lite, Catalog, Orders, Inventory Lite, Finance Lite, REST/OpenAPI, CSV import и web admin.

**Не входит:** CMS/Page Builder, Procurement automation, Analytics Builder, POS/offline, native clients, Marketplace, OCR/AI, Tax Engine, Access Control и Local Nodes.

## С чего начинать чтение

1. [BUSINESS-PLATFORM-SPECIFICATION.md](BUSINESS-PLATFORM-SPECIFICATION.md) — обязательный scope и правила Pilot 1.
2. [REQUIREMENTS-COVERAGE.md](REQUIREMENTS-COVERAGE.md) — трассировка требований, контрактов и тестов.
3. [docs/47-MVP.md](docs/47-MVP.md) — границы MVP/Pilot 1.
4. [docs/48-ROADMAP.md](docs/48-ROADMAP.md) — delivery roadmap и future horizons.
5. [docs/99-PILOT-1-DELIVERY-PLAN.md](docs/99-PILOT-1-DELIVERY-PLAN.md) — этапы, команда и stage gates.
6. [docs/DOCUMENT-MAP-v2.md](docs/DOCUMENT-MAP-v2.md) — нормативные и future-state документы.
7. [docs/03-ARCHITECTURE-OVERVIEW.md](docs/03-ARCHITECTURE-OVERVIEW.md) — целевая архитектура.
8. [docs/50-ADR-INDEX.md](docs/50-ADR-INDEX.md) — принятые архитектурные решения.
9. [VALIDATION-REPORT.md](VALIDATION-REPORT.md) — результат проверки комплекта.

## Архитектурный baseline

- Modular Monolith с bounded contexts.
- Node.js LTS + TypeScript, React + TypeScript.
- PostgreSQL 16: shared schema, `tenant_id`, RLS.
- Redis + BullMQ; transactional outbox, retry и DLQ.
- REST v1 + OpenAPI 3.1. GraphQL отложен.
- S3-compatible files storage.

## Правило приоритета документов

При конфликте требований действует порядок:

1. `BUSINESS-PLATFORM-SPECIFICATION.md`;
2. `docs/47-MVP.md` и `docs/48-ROADMAP.md`;
3. Accepted ADR;
4. доменная документация `docs/`;
5. Proposed/future-state материалы.

Документы о модулях за пределами Pilot 1 являются архитектурным резервом и не расширяют текущий scope.
