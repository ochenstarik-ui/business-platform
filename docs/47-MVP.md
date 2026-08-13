# MVP / Pilot 1 Definition

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## 1. Цель

Pilot 1 должен проверить, способен ли малый товарный бизнес вести в одной системе клиента, сделку, заказ, оплату и складское исполнение без дублирования данных.

MVP не означает реализацию всех документов `docs/`. Он считается достигнутым только после работы двух сквозных процессов у реальных пилотных компаний.

## 2. Целевая аудитория

- малый товарный бизнес/e-commerce;
- 10–50 сотрудников;
- одно юридическое лицо;
- 1–3 склада;
- до 100 одновременных пользователей tenant;
- основной язык пилота — русский.

## 3. Сквозные процессы

### BF-01 — Contact/Company → Deal → Order

1. Создание/поиск Contact или Company.
2. Создание Deal и работа по стадиям Pipeline.
3. Задача/заметка и назначение ответственного.
4. Закрытие Deal как Won.
5. Создание связанного Order с snapshot позиций и цен.

### BF-02 — Order → Payment → Reservation → Shipment

1. Draft Order не меняет остатки.
2. Confirm создаёт reservation или возвращает детальный shortage.
3. Успешная оплата создаёт immutable Finance Ledger entry.
4. Shipment списывает резерв через Stock Ledger.
5. Cancel до shipment снимает резерв.
6. Return после shipment выполняется компенсирующими проводками.
7. Completed Order прослеживается из CRM, Inventory и Finance.

## 4. Входит в Pilot 1

- tenant, users, sessions, RBAC, audit, events, notifications, files;
- Contacts, Companies, Deals, Pipelines, Tasks и notes;
- Products, Variants, Categories и базовые цены;
- Orders и управляемая машина состояний;
- Warehouses, receipts, balances, reservations, shipments и returns;
- payments, accounts, Finance Ledger и базовый Cash Flow;
- CSV import Contacts/Products;
- REST v1 + OpenAPI 3.1;
- web admin application.

## 5. Не входит

- CMS/Page Builder и публичная storefront;
- автоматическое пополнение и полный Procurement;
- конструктор Automation и BI/Analytics Builder;
- POS, fiscal devices и offline mode;
- Production, Delivery, Marketing и Communications;
- Marketplace и third-party SDK;
- desktop/mobile applications;
- OCR/AI, Tax Engine, Access Control, biometrics и Local Node.

## 6. Acceptance criteria

Основные критерии AC-001–AC-010 определены в `BUSINESS-PLATFORM-SPECIFICATION.md`.

MVP принят, если:

- BF-01/BF-02 проходят end-to-end;
- tenant isolation доказана автоматизированными негативными тестами;
- повторные команды не создают дубли финансовых/складских проводок;
- Stock и Finance ledgers проходят reconciliation;
- публичный REST API покрывает весь Pilot 1;
- пройдены performance, backup restore и security gates;
- минимум три пилотные компании выполняют процессы без помощи разработчика.

## 7. Запрет скрытого расширения scope

Наличие будущего модуля в архитектурной документации, ERD или ADR не включает его в MVP. Изменение scope допускается только через `REQ-*`, impact assessment и решение Product Owner.
