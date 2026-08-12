# Схема базы данных (Banking & Reconciliation ERD)

## 1. Обзор

Ниже представлена ER-диаграмма (Mermaid ERD), описывающая структуру базы данных для подсистем Banking Integration, Payment Reconciliation и Business Cards.

> **[FUTURE]** Подсистема не входит в Pilot 1 (`01-SCOPE.md`, §3).
>
> **Соглашения ERD.** `uuid` обозначает суррогатный первичный ключ (физически ULID в `VARCHAR(26)`). Денежные поля — `bigint *_minor` плюс `currency_code`; `decimal` для денег запрещён. `confidence_score` деньгами не является и остаётся `numeric`. Все tenant-owned таблицы содержат `tenant_id`.

## 2. Диаграмма сущностей (Mermaid ERD)

```mermaid
erDiagram
    %% Core Entities
    BankAccount ||--o{ BankTransaction : "contains"
    BankAccount ||--o{ BusinessCard : "issues"
    
    %% Bank Transactions (Immutable Source)
    BankTransaction {
        uuid id PK
        uuid bank_account_id FK
        string bank_transaction_id "External ID"
        datetime transaction_date
        bigint amount_minor
        string counterparty_inn
        string counterparty_name
        text description
        string status "UNMATCHED, PARTIALLY_MATCHED, MATCHED"
        datetime created_at
    }

    %% Business Cards
    BusinessCard ||--o{ CardTransaction : "has"
    BusinessCard {
        uuid id PK
        uuid bank_account_id FK
        string card_number_masked
        uuid employee_id FK
    }

    CardTransaction {
        uuid id PK
        uuid business_card_id FK
        uuid bank_transaction_id FK
        datetime auth_date
        bigint amount_minor
        string merchant_name
    }

    %% Receipts & Expenses
    CardTransaction ||--o| Receipt : "confirmed_by"
    Receipt {
        uuid id PK
        string file_url
        bigint total_amount_minor
        datetime receipt_date
        string ocr_status
    }

    Expense ||--o{ Receipt : "includes"
    Expense {
        uuid id PK
        uuid employee_id FK
        string status
        bigint total_amount_minor
    }

    %% Business Documents (Invoices, etc.)
    Invoice {
        uuid id PK
        string invoice_number
        bigint total_amount_minor
        bigint paid_amount_minor
        string status "UNPAID, PARTIAL, PAID"
    }

    %% Reconciliation Engine
    PaymentAllocation {
        uuid id PK
        uuid bank_transaction_id FK
        uuid invoice_id FK
        uuid expense_id FK
        bigint allocated_amount_minor
        datetime allocated_at
        string matched_by "AUTO, MANUAL"
        numeric confidence_score "e.g., 0.99"
    }

    %% Relationships for Reconciliation (One-to-many, Many-to-one)
    BankTransaction ||--o{ PaymentAllocation : "allocates"
    PaymentAllocation }o--o| Invoice : "pays"
    PaymentAllocation }o--o| Expense : "pays"

```

## 3. Комментарии к архитектуре

1. **Immutable Source**: `BankTransaction` представляет собой "сырые" данные из банка. Поля не могут изменяться пользователем.
2. **Гибкая сверка (Reconciliation)**: Сущность `PaymentAllocation` является связующим звеном (Join Table с дополнительными атрибутами). Она позволяет реализовать сценарии "один-ко-многим" (одна `BankTransaction` закрывает несколько `Invoice`) и "многие-к-одному".
3. **Card Transactions**: `CardTransaction` опционально связывается с `BankTransaction` (когда транзакция проходит клиринг) и подтверждается сканированным чеком `Receipt`.
