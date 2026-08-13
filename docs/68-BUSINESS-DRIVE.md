# 68 - Business Drive Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Overview
The Business Drive module provides a centralized, unified file management interface and storage abstraction for the entire Business Platform. It acts as the single source of truth for documents, media, and attachments, eliminating siloed file systems across CRM, Finance, and other modules by introducing a universal, highly capable file layer.

## 2. Unified User File Interface
The interface provides a seamless experience for managing files across various contexts, presenting data logically regardless of its physical storage location.

### 2.1 Drive Types
*   **My Drive**: Personal file storage for individual users, isolated and private by default.
*   **Company Drive**: Global storage for company-wide documents, policies, templates, and public assets.
*   **Team/Department Drive**: Isolated storage spaces assigned to specific organizational units (e.g., HR, Marketing, Engineering) with inherited access controls.
*   **Project Drive**: Workspaces dedicated to specific projects, automatically accessible by project members and stakeholders.
*   **Entity Files**: Contextual file views tied directly to specific business objects (e.g., all files related to a specific Customer or Deal).

### 2.2 Core Capabilities
*   **File & Folder Management**: Support for folders, nested subfolders, standard uploads, drag-and-drop interfaces, bulk upload/download, rich file previews (PDF, images, office docs), and automatic thumbnail generation.
*   **Versioning**: Comprehensive version control with version history tracking, allowing users to view, download, or restore to previous versions of a file.
*   **Lifecycle Management**: Trash bin functionality with soft delete, restore capabilities, and permanent deletion (with customizable retention policies).
*   **Discovery & Organization**: Fast full-text search, custom tagging, metadata management, and advanced filtering.
*   **Collaboration**: Inline file comments, mention support, and flexible sharing options including internal shared links and external expiring links with optional password protection.
*   **Governance & Security**: Granular role-based permissions (read, write, share, delete), configurable storage quotas per user or drive, and comprehensive audit logging (tracking who viewed, modified, shared, or downloaded specific files).

## 3. Entity <-> File Relationship (Polymorphic Attachment)
Files are treated as first-class citizens and can be universally linked to any business object in the platform.
*   **Universal Attachment Model**: Utilizing polymorphic relationships, a file can be connected to any entity (e.g., Customer <-> Contract, Deal <-> Proposal, Expense <-> Receipt).
*   **Unified System**: There are no separate or duplicate file systems inside CRM or Finance. All entity attachments are managed by the Business Drive engine, presented in contextual "Attachments" widgets inside the respective entity views.

## 4. Storage Provider Layer
The platform utilizes an abstract storage layer, allowing seamless integration with diverse internal and external storage backends.
*   **Supported Providers**: 
    *   Internal Storage (Database blobs or secure local volume)
    *   Local Storage (Standard disk storage)
    *   S3-Compatible Storage (AWS S3, MinIO, DigitalOcean Spaces, Cloudflare R2)
    *   Google Drive
    *   Yandex Disk
*   **OAuth & Sync Engine**: For external cloud providers like Google Drive and Yandex Disk, the layer handles OAuth 2.0 authentication flows, token lifecycle and refresh mechanisms, two-way sync state management, and API rate limit handling.
*   **Future Roadmap**: Native support for OneDrive, Dropbox, and WebDAV protocols.

## 5. Storage Routing
A powerful routing engine that directs file uploads to specific physical storage providers based on dynamic business rules, while maintaining a unified UI for the user.
*   **Rule-Based Routing Examples**: 
    *   *CRM Documents* -> Route to a shared Google Drive folder for easy access by sales reps.
    *   *Product Images* -> Route to public S3 buckets for fast CDN delivery.
    *   *Financial Reports/Contracts* -> Route to highly secure Internal Storage or localized servers for compliance.
*   **Seamless Experience**: Users interact with standard folders and files in the Drive UI, completely unaware that different files are distributed across varying physical providers.

## 6. Document Intelligence + Cloud Drive Workflow
Business Drive deeply integrates with the platform's Document Intelligence capabilities to automate data entry and document processing.

### 6.1 Multi-Channel Ingestion Sources
Documents can be ingested for intelligence processing from various sources:
*   Cloud Drives (Google Drive, Yandex Disk)
*   S3 Buckets
*   Mobile & Desktop Application Uploads
*   Direct Hardware Scanner Integration
*   Email Attachments (IMAP monitoring) & Messenger Bots (Telegram, WhatsApp)

### 6.2 Processing Pipeline Workflow
Example lifecycle of an automated document ingestion:
1.  **Ingestion**: A vendor uploads a file to a shared `Yandex Disk/Incoming` folder.
2.  **Trigger & Inbox**: The platform detects the new PDF via webhook or polling and queues it in the Intelligence Inbox.
3.  **OCR & Extraction**: The Document Intelligence engine processes the file, extracting line items, totals, dates, and vendor information.
4.  **Matching**: The system automatically matches the extracted vendor to CRM records and open Purchase Orders.
5.  **Draft Generation**: A Draft Expense or Bill is automatically generated with attached line items.
6.  **Post/Approval**: A finance user reviews the draft and posts it to the ledger.

## 7. Watch Folders
Automated folder monitoring to trigger specific Document Intelligence workflows without manual intervention.
*   **Configuration**: Administrators can map specific folders to specific processing rules. 
    *   *Example*: Mapping the folder "Google Drive / Чеки (Receipts)" to the rule "Recognize receipt & create Expense".
*   **Execution**: A background worker monitors these Watch Folders. When a new file is detected, it automatically triggers the configured pipeline, drastically reducing manual data entry for predictable, high-volume document types.
