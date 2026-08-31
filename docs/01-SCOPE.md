# Scope Document

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Уровни scope

Проект разделён на два уровня:

1. **Pilot 1 scope** — обязательный объём ближайшей поставки.
2. **Platform vision** — возможные последующие модули, для которых документация сохраняется как архитектурный резерв.

Наличие документа о модуле не означает его включение в Pilot 1.

## 2. Pilot 1 — In Scope

1. Core Platform: tenant, users, sessions, RBAC, audit, events, notifications, files.
2. CRM Lite: Contacts, Companies, Deals, Pipeline, Tasks, notes.
3. Catalog: Products, Variants, Categories, базовые цены.
4. Orders: создание, подтверждение, оплата, исполнение, отмена и возврат.
5. Inventory Lite: Warehouses, receipts, Stock Ledger, reservations, shipments, returns.
6. Finance Lite: payments, accounts, immutable ledger, базовый Cash Flow.
7. REST v1 + OpenAPI 3.1.
8. Web admin UI.
9. CSV import Contacts и Products.
10. Operations baseline: CI/CD, observability, backup/restore, security and performance gates.

## 3. Pilot 1 — Out of Scope

- CMS, Site/Page Builder и hosting публичных сайтов;
- Procurement automation и Production;
- POS, fiscal devices и offline-first;
- Delivery, Marketing, Communications и advanced CRM Builder;
- advanced Automation и Analytics/BI Builder;
- GraphQL gateway;
- Marketplace, SDK и модульная монетизация;
- desktop/mobile applications;
- Document Intelligence/OCR/AI;
- AI Gateway (BYOAI) и AI-агенты (`100`–`102`);
- Banking, Tax Engine, Tax Packs и регламентированная отчётность;
- Access Control, Attendance, Biometrics и hardware connectors;
- Local Node и distributed on-premise topology.

## 4. Platform Vision

После положительного Pilot 1 могут развиваться CMS/Commerce, Procurement, POS, Production, Delivery, Finance/Analytics, Marketing/Communications, Marketplace, native clients, document intelligence, tax/accounting, attendance и edge deployments.

Порядок определяется данными пилота и stage gates из `48-ROADMAP.md`, а не номером документа.

## 5. Ограничения Pilot 1

- одна продуктовая вертикаль: малый товарный бизнес/e-commerce;
- одно юридическое лицо на tenant;
- одна базовая валюта tenant;
- 1–3 склада;
- до 100 concurrent users на tenant;
- SaaS deployment является эталонным; on-premise поддерживается архитектурно, но не блокирует пилот;
- русский UI обязателен; английская локализация не блокирует Pilot 1;
- интеграции ограничены email и выбранным payment adapter/sandbox.

## 6. Зависимости

- Order зависит от Catalog и CRM customer identity.
- Reservation/Shipment зависят от Order и Inventory Ledger.
- Payment/Finance Ledger зависят от Order.
- Audit, Permissions, Events и Tenancy являются cross-cutting platform services.

## 7. Управление изменениями

Scope изменяется только через идентифицированное `REQ-*`, acceptance criteria, оценку влияния и решение Product Owner. Future-state документация не может неявно добавить работу в Pilot 1.
