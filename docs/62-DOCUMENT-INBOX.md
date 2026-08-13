# Единый Входящий Ящик (Document Inbox)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор (Overview)

Document Inbox — это централизованное хранилище и интерфейс для всех входящих первичных документов в Business Platform. Цель — собрать все документы в одном месте, независимо от того, как они поступили в компанию, и пропустить их через процесс распознавания и утверждения.

## 2. Каналы поступления (Ingestion Channels)

Документы могут попадать в Inbox через множество каналов:
1. **Email Parsing:** Каждому Tenant выделяется уникальный email (например, `docs@tenant-xyz.business-platform.com`). Сервис слушает этот ящик и извлекает PDF, JPG, PNG вложения.
2. **Mobile App:** Фотографирование чеков и накладных камерой смартфона.
3. **Desktop/Web Upload:** Ручное перетаскивание файлов (Drag-and-Drop) в браузере.
4. **API / Messengers:** Интеграция с Telegram/WhatsApp ботами, куда сотрудники могут отправлять чеки.
5. **Scanners / FTP:** Загрузка сканерами по FTP/WebDAV.

## 3. Статусы документа (Lifecycle & Statuses)

Каждый документ проходит определенный жизненный цикл (State Machine):

```mermaid
stateDiagram-v2
    [*] --> Uploaded
    Uploaded --> Processing : OCR & Intelligence triggered
    Processing --> NeedsReview : Low confidence or missing data
    Processing --> AutoApproved : High confidence & validation passed
    Processing --> Failed : Corrupted file / Unreadable
    NeedsReview --> Approved : User reviewed & saved
    NeedsReview --> Rejected : User deleted/rejected
    Approved --> Posted : Accounting entry created
```

- `Uploaded`: Файл загружен в хранилище (S3), метаданные созданы.
- `Processing`: Документ поставлен в очередь OCR через общую Job/Event Infrastructure платформы (BullMQ поверх Redis, см. ADR-004).
- `Needs Review`: OCR завершен, но есть сомнения (низкий confidence, не найден товар, математика не сходится). Требуется участие человека.
- `Auto Approved`: Документ полностью распознан на 100% и соответствует правилам авто-одобрения.
- `Approved`: Пользователь проверил данные и подтвердил их корректность.
- `Posted`: Документ проведен в учете (созданы движения по регистрам).
- `Failed`: Ошибка обработки.
- `Rejected`: Отклонен (спам, дубликат).

## 4. Сущности БД (Data Model)

```sql
CREATE TABLE document_inbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    source_channel VARCHAR(50) NOT NULL, -- 'EMAIL', 'MOBILE', 'WEB'
    original_filename VARCHAR(255),
    storage_path TEXT NOT NULL,
    mime_type VARCHAR(100),
    status VARCHAR(50) NOT NULL DEFAULT 'UPLOADED',
    document_type VARCHAR(50), -- 'INVOICE', 'RECEIPT'
    ocr_result_json JSONB,
    confidence_score FLOAT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX idx_inbox_tenant_status ON document_inbox(tenant_id, status);
```

## 5. Обработка дубликатов (Deduplication)

При загрузке нового файла вычисляется его хеш (SHA-256). Если в рамках Tenant уже существует документ с таким хешем в статусах `Uploaded`, `Processing`, `Needs Review`, `Approved`, `Posted`, новый файл помечается как `Rejected` с причиной `DUPLICATE`.
Также дубликаты могут выявляться на этапе Intelligence (совпадение ИНН + Номер документа + Дата).

## 6. Пользовательский интерфейс (UI Inbox)

UI Inbox представляет собой список документов с превью (Thumbnails) и быстрыми фильтрами по статусам (в первую очередь `Needs Review`). Поддерживается массовое выделение (Bulk Actions) для удаления спама или массового утверждения.

## 7. Inbox review contract

Inbox является workflow-представлением над `Document`, `RecognitionRun` и assignment, но не вторым владельцем файла. Queue item содержит source, received time, classification, lifecycle state, assignee, SLA, duplicate/confidence/risk flags и correlation id.

Разрешены bulk assign, retry recognition, mark duplicate и reject с reason. Bulk posting запрещён, если хотя бы один документ не проходит hard safety checks. Claim/assignment использует optimistic concurrency, чтобы два reviewer не подтвердили один документ одновременно.

События `DocumentReceived`, `DocumentDuplicateSuspected`, `RecognitionCompleted`, `DocumentReviewRequested`, `DocumentApproved`, `DocumentRejected`, `DocumentPosted` доставляются через общую Job/Event Infrastructure.
