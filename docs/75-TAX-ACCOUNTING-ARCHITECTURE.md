# Архитектура Налогового и Управленческого Учета (Tax & Accounting Architecture)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор (Tax Engine Overview)

В платформе Business Platform реализовано четкое разделение между операционным доменом (Sales, Purchasing, Inventory, HR) и налогово-бухгалтерским доменом (Tax & Accounting Engine).

Tax Engine — это независимая подсистема, которая подписывается на события операционного домена (Event-Driven) или периодически агрегирует данные, и на их основе формирует проводки, регистры и налоговые расчеты.

## 2. Разделение Доменов (Domains vs Tax)

Ключевой архитектурный принцип: **Операционные сущности ничего не знают о налогах.**

Например, сущность `Order` или `Invoice` в домене Sales содержит только суммы, скидки и товары. Операционный домен не рассчитывает НДС к уплате в бюджет и не формирует бухгалтерские проводки.

### 2.1. Поток данных
1. Пользователь создает и проводит `SalesInvoice` в операционном домене.
2. Система публикует событие `SalesInvoicePosted`.
3. Подсистема Tax Engine перехватывает событие.
4. На основе правил (Tax Rules) Tax Engine генерирует финансовые транзакции (Journal Entries), обновляет налоговые регистры (Tax Registers) и начисляет налоги.

## 3. Модульный монолит

Архитектура построена по принципу "Modular Monolith First, Service-Ready Later". Tax Engine физически находится в том же репозитории и работает в том же Node.js процессе, что и операционные домены, но логически изолирован (отдельные схемы БД, отдельные интерфейсы).
Это обеспечивает транзакционную целостность при необходимости, но позволяет легко вынести Tax Engine в отдельный микросервис в будущем.

## 4. Мультитенантность (Multi-tenant SaaS)

Tax Engine проектируется с учетом SaaS-архитектуры. Каждый тенант (Tenant / Company) имеет свои собственные изолированные налоговые регистры и настройки периодов.

## 5. Единое Ядро (Unified Core)

Базовые справочники имеют единственного владельца согласно `06-SOURCE-OF-TRUTH`: `Customer` — роль CRM Contact/Company, Product — Commerce Catalog, BankAccount — Banking. Tax Engine ссылается на них, но не дублирует.

## 6. Границы налогового домена

Core предоставляет нейтральные факты операций и extension points. Налоговые правила конкретной страны существуют только в версионируемом Tax Pack. Core не содержит названий местных деклараций, ставок, кодов льгот или календарей регулятора.

Основные сущности:

- `TaxJurisdiction` — территория и компетентный орган;
- `TaxRegime` — выбранный tenant режим в юрисдикции с effective dates;
- `TaxPack` — подписанный versioned package правил/схем/отчётов;
- `TaxRule` — условие, recognition event, calculation/action и priority;
- `TaxRate` — тип/значение/основание/effective interval;
- `TaxPeriod` — operational close lifecycle;
- `TaxSnapshot` — immutable reproducibility package;
- `TaxAdjustment` — компенсирующее исправление;
- `SupportingDocumentLink` — evidence без дублирования Document.

## 7. Recognition events

Tax Engine потребляет нейтральные события `InvoicePosted`, `PaymentCaptured`, `ShipmentCompleted`, `ExpensePosted`, `BankTransactionReconciled`, `AssetEventRecorded` и создаёт tax facts. Выбор события признания зависит от TaxRegime/TaxRule (cash/accrual/other), а не от hard-coded ветвления в Commerce/Finance.

## 8. Безопасность и воспроизводимость

Каждый расчёт сохраняет TaxPack/version, rules/rates, source facts, effective timestamps, rounding policy, manual overrides и supporting documents. Пересчёт из snapshot должен давать тот же результат. Закрытый период не переписывается; исправление создаёт adjustment в допустимом периоде.
