# 05-FINANCE-ERD: Финансы и Учет (Finance)

Описывает структуру счетов, транзакций, бюджетирования и взаиморасчетов.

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
        string currency
        decimal current_balance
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
        uuid transaction_id FK
        uuid account_id FK
        decimal amount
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
        uuid counterparty_id FK
        string debt_type "Receivable, Payable"
        decimal principal_amount
        decimal outstanding_amount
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
