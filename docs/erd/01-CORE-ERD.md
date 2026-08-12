# 01-CORE-ERD: Ядро платформы (Core Platform)

Диаграмма описывает базовые системные сущности: организационную структуру, пользователей, права доступа, метаданные и системные журналы.

```mermaid
erDiagram
    TENANT ||--o{ ORGANIZATION : owns
    TENANT ||--o{ USER : contains
    TENANT ||--o{ ROLE : defines
    TENANT ||--o{ ENTITY_TYPE : defines
    
    ORGANIZATION ||--o{ BRANCH : has
    BRANCH ||--o{ DEPARTMENT : has
    DEPARTMENT ||--o{ TEAM : has
    
    USER ||--o{ EMPLOYEE : acts_as
    USER ||--o{ USER_SESSION : creates
    USER ||--o{ USER_DEVICE : registers
    USER }|--|{ USER_ROLE : assigned
    
    EMPLOYEE }o--|| BRANCH : works_at
    EMPLOYEE }o--|| DEPARTMENT : belongs_to
    EMPLOYEE }o--|| TEAM : member_of
    
    ROLE ||--o{ ROLE_PERMISSION : grants
    USER_ROLE }o--|| ROLE : references
    
    ENTITY_TYPE ||--o{ FIELD_DEFINITION : has_custom_fields
    ENTITY_TYPE ||--o{ ENTITY : instantiates
    
    ENTITY ||--o{ ENTITY_HISTORY : tracks
    ENTITY ||--o{ FILE_REFERENCE : contains
    ENTITY ||--o{ AUDIT_LOG : generates
    
    FILE ||--o{ FILE_REFERENCE : linked_to
    
    EVENT ||--o{ EVENT_LOG : recorded_in
    
    USER ||--o{ NOTIFICATION_PREFERENCE : configures
    USER ||--o{ NOTIFICATION : receives
    
    TENANT ||--o{ SETTING : configures
    TENANT ||--o{ FEATURE_FLAG : enables

    TENANT {
        uuid id PK
        string name
        string domain
        string status
        timestamp created_at
    }

    USER {
        uuid id PK
        uuid tenant_id FK
        string email
        string password_hash
        string status
        jsonb preferences
    }

    ROLE {
        uuid id PK
        uuid tenant_id FK
        string name
        string description
        boolean is_system
    }

    ENTITY_TYPE {
        uuid id PK
        string code "e.g., product, order"
        string name
    }

    ENTITY {
        uuid id PK
        uuid type_id FK
        uuid tenant_id FK
        jsonb custom_fields
        timestamp created_at
        uuid created_by FK
    }
```
