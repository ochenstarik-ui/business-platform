# 10. Edge Compute & Document Intelligence ERD

```mermaid
erDiagram
    Device ||--o{ DeviceCapability : has
    Device ||--o{ Worker : hosts
    Worker ||--o{ WorkerCapability : possesses
    Worker ||--o{ JobAssignment : receives
    Job ||--o{ JobAssignment : has
    Device ||--o{ SyncSession : performs
    SyncSession ||--o{ SyncCursor : uses
    DocumentInboxItem ||--o| DocumentSource : originates_from
    DocumentInboxItem ||--o{ DocumentRecognition : undergoes
    DocumentRecognition ||--o{ RecognitionField : extracts
    DocumentRecognition ||--o{ RecognitionLine : extracts
    DocumentRecognition ||--o| SupplierProductMapping : maps_to
    DocumentRecognition ||--o{ DocumentDuplicate : flags
    DocumentRecognition ||--o{ DocumentReview : requires
    DocumentRecognition ||--o| DocumentTemplate : matches

    Device {
        uuid id
        string name
        string os
        string version
        timestamp last_seen
    }

    DeviceCapability {
        uuid id
        uuid device_id
        string capability_name
    }

    Worker {
        uuid id
        uuid device_id
        string status
    }

    WorkerCapability {
        uuid id
        uuid worker_id
        string capability_name
    }

    Job {
        uuid id
        string type
        string status
        json payload
    }

    JobAssignment {
        uuid id
        uuid job_id
        uuid worker_id
        string status
    }

    SyncSession {
        uuid id
        uuid device_id
        timestamp started_at
        timestamp ended_at
    }

    SyncCursor {
        uuid id
        uuid sync_session_id
        string entity_type
        timestamp last_synced
    }

    DocumentInboxItem {
        uuid id
        uuid document_source_id
        string status
        string file_url
        timestamp received_at
    }

    DocumentSource {
        uuid id
        string type
        string details
    }

    DocumentRecognition {
        uuid id
        uuid document_inbox_item_id
        uuid template_id
        string status
        float confidence_score
    }

    RecognitionField {
        uuid id
        uuid document_recognition_id
        string field_name
        string extracted_value
        float confidence
    }

    RecognitionLine {
        uuid id
        uuid document_recognition_id
        int line_number
        string text
    }

    SupplierProductMapping {
        uuid id
        uuid document_recognition_id
        uuid supplier_id
        uuid product_id
    }

    DocumentDuplicate {
        uuid id
        uuid document_recognition_id
        uuid original_document_id
    }

    DocumentReview {
        uuid id
        uuid document_recognition_id
        uuid reviewer_id
        string status
        text comments
    }

    DocumentTemplate {
        uuid id
        string name
        json schema
    }
```
