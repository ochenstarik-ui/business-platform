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
3. [docs/pilot1/README.md](docs/pilot1/README.md) — нормативные контракты Pilot 1: ERD, машины состояний, RBAC, инварианты, события, ошибки, импорт, нагрузка.
4. [api/openapi.yaml](api/openapi.yaml) — исполнимый REST-контракт Pilot 1.
5. [docs/47-MVP.md](docs/47-MVP.md) — границы MVP/Pilot 1.
6. [docs/48-ROADMAP.md](docs/48-ROADMAP.md) — delivery roadmap и future horizons.
7. [docs/99-PILOT-1-DELIVERY-PLAN.md](docs/99-PILOT-1-DELIVERY-PLAN.md) — этапы, команда и stage gates.
8. [docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md](docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md) — план разработки: задачи, зависимости, критический путь, риски.
9. [docs/DOCUMENT-MAP-v2.md](docs/DOCUMENT-MAP-v2.md) — нормативные и future-state документы.
10. [docs/03-ARCHITECTURE-OVERVIEW.md](docs/03-ARCHITECTURE-OVERVIEW.md) — целевая архитектура.
11. [docs/50-ADR-INDEX.md](docs/50-ADR-INDEX.md) — принятые архитектурные решения.
12. [VALIDATION-REPORT.md](VALIDATION-REPORT.md) — результат проверки комплекта.

## Структура репозитория

```
BUSINESS-PLATFORM-SPECIFICATION.md   мастер-спецификация Pilot 1
REQUIREMENTS-COVERAGE.md             трассировка требований
api/openapi.yaml                     исполнимый REST-контракт Pilot 1
docs/pilot1/                         нормативные контракты первой поставки
docs/00..99-*.md                     целевая архитектура платформы
docs/adr/                            принятые архитектурные решения
docs/erd/                            reference-ERD по доменам
scripts/check-docs.mjs               проверка согласованности комплекта
```

## Проверка комплекта

```bash
npm run check
```

Скрипт проверяет внутренние ссылки, синхронность ADR-индекса, отсутствие запрещённых типов для денег и наличие всех обязательных артефактов. То же выполняется в CI на каждый push и pull request.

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
