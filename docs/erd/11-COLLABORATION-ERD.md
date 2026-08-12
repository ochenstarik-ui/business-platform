# 11 - Collaboration Platform ERD

```mermaid
erDiagram
    %% Conversations & Messaging
    CONVERSATION {
        uuid id PK
        string type "direct | group | channel"
        string name
    }
    CHANNEL {
        uuid id PK
        uuid conversation_id FK
        string visibility "public | private"
    }
    MESSAGE {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        text content
        datetime created_at
    }
    THREAD {
        uuid id PK
        uuid parent_message_id FK
    }

    %% Drive & Files
    DRIVE {
        uuid id PK
        string type "personal | shared | company"
        string name
    }
    FOLDER {
        uuid id PK
        uuid drive_id FK
        uuid parent_folder_id FK
        string name
    }
    FILE {
        uuid id PK
        uuid folder_id FK
        string name
        int size
    }

    %% Calendar
    EVENT {
        uuid id PK
        string title
        datetime start_time
        datetime end_time
        uuid organizer_id FK
    }

    %% Knowledge Base
    SPACE {
        uuid id PK
        string name
    }
    CATEGORY {
        uuid id PK
        uuid space_id FK
        uuid parent_category_id FK
        string name
    }
    ARTICLE {
        uuid id PK
        uuid category_id FK
        string title
        text content
    }

    %% Relationships
    CONVERSATION ||--o{ MESSAGE : contains
    CONVERSATION ||--o| CHANNEL : is
    MESSAGE ||--o| THREAD : starts
    THREAD ||--o{ MESSAGE : contains

    DRIVE ||--o{ FOLDER : contains
    FOLDER ||--o{ FOLDER : contains
    FOLDER ||--o{ FILE : contains

    SPACE ||--o{ CATEGORY : contains
    CATEGORY ||--o{ CATEGORY : contains
    CATEGORY ||--o{ ARTICLE : contains
```
