# ADR 012: Document Intelligence & OCR Pipeline Architecture

## Status
Accepted

## Context
Business Platform needs a robust system to process incoming documents (Invoices, Receipts). The OCR and Document Intelligence process is compute-intensive and requires high accuracy. We need to decide on the architecture for the OCR engine (Cloud API vs Local/Self-hosted) and the strategy for retaining original files to ensure compliance and auditability. The platform must support both SaaS and On-Premise deployments.

## Decision

### 1. Hybrid OCR Architecture (Cloud + Edge/Local Worker)
We will implement an interface-based architecture for the OCR Engine:
- **Cloud Provider (Default for SaaS):** Use a Managed Cloud Service (e.g., Google Cloud Document AI, AWS Textract) as the primary engine for the SaaS offering. This provides state-of-the-art accuracy, scaling, and out-of-the-box invoice parsing models without maintaining our own ML infrastructure.
- **Local Edge Worker (For On-Premise/Privacy-strict Tenants):** Implement a fallback/alternative local OCR worker using open-source tools (e.g., Tesseract OCR, Donut, EasyOCR) running in isolated Docker containers. This is crucial for on-premise deployments or clients who cannot send documents to public cloud APIs due to GDPR/compliance reasons.

The application core will communicate with an abstract `IOcrProvider` interface.

### 2. Original File Retention Strategy
Original documents (PDFs, Images) are critical legal artifacts. 
- **Immutable Storage:** Original files will be stored in an Object Storage (S3-compatible) bucket and marked as immutable (read-only after creation).
- **Retention Period:** Files will be kept indefinitely unless explicitly purged by a retention policy configured by the Tenant (e.g., "delete after 7 years for tax compliance").
- **Database Reference:** The `document_inbox` table will store the relative `storage_path`.
- **Derived Files:** Any processed files (e.g., thumbnails, binarized images) will be stored in a separate temporary bucket/cache and can be regenerated on the fly.

### 3. Asynchronous Processing
OCR will be fully asynchronous. Uploading a document will immediately yield a `202 Accepted` response. Processing is orchestrated through the platform's shared **Job/Event Infrastructure** defined in ADR-004 — transactional outbox plus BullMQ on Redis, with retries and a dead letter queue. Document Intelligence introduces no separate message broker: a dedicated broker for one module would fragment operational tooling and duplicate the retry and DLQ semantics that already exist.

Should ingestion volume ever exceed what BullMQ handles comfortably, the migration path is the one ADR-004 already names (Kafka or Redpanda) and applies to the whole platform, not to this module alone.

## Consequences

**Positive:**
- High accuracy for SaaS users out of the box using Cloud APIs.
- Flexibility to deploy in air-gapped environments.
- Legal compliance guaranteed by immutable storage.
- Highly scalable due to asynchronous processing.

**Negative:**
- Increased complexity in maintaining two OCR implementations (Cloud API wrapper and Local ML models).
- Storage costs for keeping original files indefinitely (mitigated by using cold storage tiers in S3).
