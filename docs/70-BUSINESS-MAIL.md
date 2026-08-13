# Business Mail & Communications Architecture

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Overview
The Business Mail module centralizes external and internal communications. It provides email synchronization, deep integration with CRM and Project modules, automated Document Intelligence routing, and Telephony/Contact Center logging.

## 2. Mail Connectors & Sync
The Mail Sync Service connects to external mail providers to pull and push emails.

### 2.1 Supported Protocols & Providers
- **Providers**: Gmail (OAuth/API), Microsoft 365 (Graph API), Yandex Mail.
- **Protocols**: Generic IMAP (for receiving) and SMTP (for sending).

### 2.2 Sync Mechanics
- **Ingestion**: Listens via Webhooks/Push (Graph API/Gmail) or IMAP IDLE.
- **Storage**: Emails are stored as `Activity` records with type `Email`. 
- **Threading**: Uses `Message-ID`, `In-Reply-To`, and `References` headers to thread conversations properly.

## 3. CRM & Business Object Linking
Emails are automatically or manually linked to relevant business entities to build a comprehensive Activity Timeline.

### 3.1 Auto-Linking Logic
- **By Email Address**: Matches sender/recipient addresses against Contact, Lead, Customer, Supplier, or Employee records.
- **By Reference/Tag**: Extracts entity IDs from subjects (e.g., `[Deal #1234]`) or specific tracking pixels/headers.
- **Timeline View**: The unified timeline for a Deal or Order aggregates all linked emails, providing context without navigating away.

## 4. Mail + Document Intelligence (Workflow)
The platform seamlessly bridges communication and operations through automated document processing.

### 4.1 Automated Attachment Routing
Attachments matching specific criteria (e.g., PDF, XML) are forwarded to the **Document Inbox**.

### 4.2 Workflow Example: Invoice Processing
1. **Receipt**: A supplier emails `invoice_august.pdf` to `ap@company.com`.
2. **Extraction**: The Mail Sync Service ingests the email, detaches the PDF, and sends it to the Document Inbox.
3. **OCR & Intelligence**: The Document AI service performs OCR and semantic extraction (Vendor Name, Total, Line Items, PO Number).
4. **Recognition & Matching**: The system identifies the supplier based on the extracted text and matches the PO Number to an existing Purchase Order.
5. **Draft Creation**: A `Goods Receipt` or `Draft Bill` is automatically generated and linked to the Purchase Order.
6. **Notification**: The responsible AP employee receives a notification: "Draft Bill generated for Supplier X. Please review and approve."

## 5. Telephony & Contact Center Integration
Beyond email, the module acts as the system of record for voice communications.

### 5.1 Call Logging & Telephony Connectors
- **Connectors**: Integrates with Cloud PBX and VoIP providers (e.g., Asterisk, Twilio, RingCentral) via webhooks.
- **Incoming/Outgoing Calls**: Webhooks trigger real-time pop-ups for agents.
- **Caller ID & CRM Lookup**: Inbound numbers are instantly matched against Contacts/Leads to display caller context.
- **Call History**: Recorded as `Activity` records (Type: `Call`). Includes start time, duration, status (Missed, Answered), and agent ID.

### 5.2 Post-Call Actions
- **Recordings**: Stores external URLs or references to call recordings for playback within the CRM timeline.
- **Notes & Next Steps**: Agents can attach manual notes to the call record.
- **Automation**: Unknown numbers can automatically generate a new Lead. Missed calls can automatically generate follow-up Tasks for the assigned owner.
