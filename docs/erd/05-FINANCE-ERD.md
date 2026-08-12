# 05-FINANCE-ERD: Финансы и Учет (Finance)

Описывает структуру счетов, транзакций, бюджетирования и взаиморасчетов.

> **Соглашения ERD.** `uuid` обозначает суррогатный первичный ключ; физически это ULID в `VARCHAR(26)`. Денежные поля — `bigint *_minor` плюс `currency_code` (ISO 4217); `decimal` для денег запрещён. Все tenant-owned таблицы содержат `tenant_id`.
>
> **Балансы.** `ACCOUNT.current_balance_minor` — проекция, вычисляемая из `TRANSACTION_LINE`, а не независимо редактируемое поле. Финансовая проводка неизменяема: исправление выполняется компенсирующей проводкой (`29-FINANCE.md`).

```mermaid
erDiagram
    ACCOUNT ||--o{ BANK_ACCOUNT : sub_type
    ACCOUNT ||--o{ CASHBOX : sub_type
    
    ACCOUNT ||--o{ TRANSACTION : debits
    ACCOUNT ||--o{ TRANSACTION : credits
    
    TRANSACTION ||--o{ TRANSACTION_LINE : contains
    
    INCOME_CATEGORY ||--o{ TRANSACTION_LINE : categorizes
    EXPENSE_CATEGORY ||--o{ TRANSACTION_LINE : categorizes
    
    BUDGET ||--o{ BUDGET_LINE : allocates
    INCOME_CATEGORY ||--o{ BUDGET_LINE : tracks
    EXPENSE_CATEGORY ||--o{ BUDGET_LINE : tracks
    
    COUNTERPARTY ||--o{ TRANSACTION : involved_in
    COUNTERPARTY ||--o{ DEBT : owes_or_owed
    
    DEBT ||--o{ TRANSACTION : settled_by

    ACCOUNT {
        uuid id PK
        uuid tenant_id FK
        string name
        string type "Asset, Liability, Equity, Revenue, Expense"
        string currency_code
        bigint current_balance_minor "projection"
    }

    TRANSACTION {
        uuid id PK
        uuid tenant_id FK
        uuid counterparty_id FK
        date transaction_date
        string status "Pending, Completed, Reconciled, Void"
        string reference_document
        text description
    }

    TRANSACTION_LINE {
        uuid id PK
        uuid tenant_id FK
        uuid transaction_id FK
        uuid account_id FK
        bigint amount_minor
        string currency_code
        string entry_type "Debit, Credit"
    }

    COUNTERPARTY {
        uuid id PK
        uuid tenant_id FK
        string name
        string type "Customer, Supplier, Employee, TaxAuthority"
        string tax_id
    }

    DEBT {
        uuid id PK
        uuid tenant_id FK
        uuid counterparty_id FK
        string debt_type "Receivable, Payable"
        bigint principal_amount_minor
        bigint outstanding_amount_minor
        string currency_code
        date due_date
        string status
    }

    BUDGET {
        uuid id PK
        uuid tenant_id FK
        string name
        string period "Monthly, Quarterly, Annual"
        date start_date
        date end_date
    }
```
