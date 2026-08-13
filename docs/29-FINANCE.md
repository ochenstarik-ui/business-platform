# Спецификация подсистемы Finance

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## Обзор и архитектурные принципы

Подсистема **Finance** предназначена для ведения **управленческого учета** (management accounting), а не налогового или фискального.
- Жесткое разделение: управленческий учет ведется в рамках Business Platform. Фискальный учет реализуется через внешние интеграции (1С, QuickBooks и т.д.).
- **Хранение денег**: Все денежные значения хранятся как `BIGINT` в минимальных единицах валюты с ISO 4217 `currency_code`. Тип float **ЗАПРЕЩЕН** для работы с деньгами.

## Базовые сущности

- **Account (Счет)**: `id`, `name`, `type` (cash, bank, card, crypto, virtual), `currency`, `balance`, `is_active`.
- **CashBox (Касса)**: Физический кассовый аппарат, привязанный к POS терминалу.
- **BankAccount (Банковский счет)**: `IBAN` (или номер счета), `bank_name`, `BIC`.
- **Transaction (Транзакция)**: `id`, `account_id`, `amount`, `direction` (in/out), `category_id`, `counterparty_id`, `date`, `description`, `status` (pending/completed/cancelled), `reference_type`, `reference_id`.
- **TransactionLine**: Используется для сплитования транзакций (один платеж разбивается на несколько категорий).
- **Income (Доход)**: Входящий денежный поток (продажи, услуги, проценты и т.д.).
- **Expense (Расход)**: Исходящий денежный поток (зарплаты, аренда, маркетинг, COGS).
- **IncomeCategory / ExpenseCategory**: Иерархический справочник статей доходов и расходов.
- **Budget (Бюджет)**: `period`, `category_id`, `planned_amount`.
- **BudgetLine**: Детализация бюджета по статьям.
- **Counterparty (Контрагент)**: Клиент, поставщик, сотрудник, банк. Переиспользует сущности `Company` / `Contact` из модуля CRM.

## Финансовые отчеты и инструменты

### Cash Flow statement (Движение денежных средств, ДДС)
- Операционная деятельность (Operating activities).
- Инвестиционная деятельность (Investing activities).
- Финансовая деятельность (Financing activities).
- Сравнение периодов (Period comparison).
- Сравнение плана и факта (Budget vs actual).

### P&L statement (Отчет о прибылях и убытках, ОПиУ)
- Выручка по категориям, продуктам, периодам.
- Себестоимость реализованной продукции (COGS берется из стоимости складских остатков подсистемы Inventory).
- Валовая прибыль (Gross profit) и маржинальность.
- Операционные расходы (Operating expenses).
- EBITDA, Чистая прибыль (Net profit).
- Сравнение периодов.

### Accounts Receivable (Дебиторская задолженность)
- Долги контрагентов бизнесу.
- Жизненный цикл: Invoice sent → partially paid → overdue.
- **Aging report** (Отчет по срокам долга): разбивка 0-30, 30-60, 60-90, 90+ дней.
- Автоматические уведомления о просроченной задолженности (Overdue notifications).

### Accounts Payable (Кредиторская задолженность)
- Долги бизнеса поставщикам.
- Платежный календарь (расписание предстоящих выплат).
- Алерты о просроченных платежах.

### Payment Calendar (Платежный календарь)
- Календарное представление всех входящих и исходящих ожидаемых платежей.
- План vs Факт.
- Прогноз кассового разрыва (Cash position forecast).

### Bank Reconciliation (Банковская выверка)
- Импорт банковских выписок (форматы CSV, QIF, OFX).
- Автоматический и ручной мэтчинг транзакций с записями в системе.
- Разбор нераспознанных операций (Unmatched items review).
- Сохранение истории сессий выверки.

## Мультивалютность (Multi-currency)
- Проведение транзакций в любой валюте.
- Курсы валют: устанавливаются вручную или обновляются автоматически через API.
- Наличие базовой валюты (Base currency) тенанта для формирования отчетности.
- Отслеживание курсовых разниц (Currency gain/loss tracking).

## Интеграция с другими модулями
Финансовый модуль не существует в вакууме:
- Заказ клиента оплачен → создается Income transaction.
- Приемка по Заказу поставщику (Purchase Order) → создается Expense transaction.
- Выплата зарплаты → Expense transaction.
- Списание брака на складе (Inventory) → Expense transaction (убыток).
- Продажа через POS → Income transaction (CashBox).

## События (Events)
- `transaction.created`
- `payment.received`
- `expense.created`
- `budget.exceeded`
- `debt.overdue`

## Диаграммы

### Finance ER Diagram

```mermaid
erDiagram
    Account {
        uuid id PK
        string name
        string type
        string currency
        int balance_cents
    }
    Transaction {
        uuid id PK
        uuid account_id FK
        int amount_cents
        string direction
        string status
        date date
        uuid counterparty_id
    }
    Category {
        uuid id PK
        string name
        string type
        uuid parent_id FK
    }
    TransactionLine {
        uuid id PK
        uuid transaction_id FK
        uuid category_id FK
        int amount_cents
    }
    Budget {
        uuid id PK
        date period_start
        date period_end
    }
    BudgetLine {
        uuid id PK
        uuid budget_id FK
        uuid category_id FK
        int planned_amount_cents
    }

    Account ||--o{ Transaction : "has"
    Transaction ||--|{ TransactionLine : "split into"
    Category ||--o{ TransactionLine : "classifies"
    Budget ||--|{ BudgetLine : "contains"
    Category ||--o{ BudgetLine : "budgeted in"
```

### Transaction Flow (Order Payment)

```mermaid
sequenceDiagram
    participant CRM as CRM / Order
    participant INV as Inventory
    participant FIN as Finance
    participant B as Bank / Gateway

    CRM->>FIN: Create Invoice (Accounts Receivable)
    CRM->>INV: Reserve Goods
    B->>FIN: Payment Received Webhook
    FIN->>FIN: Create Income Transaction
    FIN->>FIN: Update Account Balance
    FIN->>FIN: Clear Accounts Receivable Debt
    FIN->>CRM: Event: payment.received
    CRM->>CRM: Order Status -> Paid
    CRM->>INV: Trigger Shipment
    INV->>INV: Release Reservation & Deduct Stock
```
