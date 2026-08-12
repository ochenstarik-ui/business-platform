# 02-CRM-ERD: Управление взаимоотношениями с клиентами (CRM)

Описывает структуру данных для CRM: контакты, компании, лиды, сделки и связанные активности.

> **Соглашения ERD.** `uuid` в диаграммах обозначает суррогатный первичный ключ; физически это ULID в `VARCHAR(26)` (`07-DATABASE-ARCHITECTURE.md`, §2.1). Денежные поля обозначены как `bigint *_minor` и всегда сопровождаются `currency_code` (ISO 4217). Тип `decimal` для денег запрещён. Все tenant-owned таблицы содержат `tenant_id`, даже если он опущен на диаграмме ради читаемости дочерних сущностей.

```mermaid
erDiagram
    COMPANY ||--o{ CONTACT : employs
    COMPANY ||--o{ LEAD : generates
    COMPANY ||--o{ DEAL : involved_in
    
    CONTACT ||--o{ LEAD : associated_with
    CONTACT ||--o{ DEAL : stakeholder
    
    PIPELINE ||--o{ PIPELINE_STAGE : contains
    PIPELINE_STAGE ||--o{ DEAL : holds
    
    DEAL ||--o{ QUOTE : requests
    QUOTE ||--o{ QUOTE_LINE : contains
    
    %% Polymorphic relations for activities and tasks
    ACTIVITY }o--|| COMPANY : related_to
    ACTIVITY }o--|| CONTACT : related_to
    ACTIVITY }o--|| LEAD : related_to
    ACTIVITY }o--|| DEAL : related_to
    
    TASK }o--|| COMPANY : related_to
    TASK }o--|| CONTACT : related_to
    TASK }o--|| LEAD : related_to
    TASK }o--|| DEAL : related_to

    COMPANY {
        uuid id PK
        uuid tenant_id FK
        string name
        string industry
        string website
        jsonb custom_fields
    }

    CONTACT {
        uuid id PK
        uuid tenant_id FK
        uuid company_id FK
        string first_name
        string last_name
        string email
        string phone
        jsonb custom_fields
    }

    LEAD {
        uuid id PK
        uuid tenant_id FK
        string title
        string status
        bigint estimated_value_minor
        string currency_code
        uuid assignee_id FK
    }

    DEAL {
        uuid id PK
        uuid tenant_id FK
        uuid stage_id FK
        string name
        bigint amount_minor
        string currency_code
        date expected_close_date
        string status "Open, Won, Lost"
    }

    ACTIVITY {
        uuid id PK
        string type "Call, Email, Meeting"
        string subject
        text description
        timestamp occurred_at
        uuid entity_id FK "Polymorphic"
        string entity_type "Polymorphic"
    }

    TASK {
        uuid id PK
        string title
        date due_date
        string status
        uuid assignee_id FK
        uuid entity_id FK "Polymorphic"
    }
```
