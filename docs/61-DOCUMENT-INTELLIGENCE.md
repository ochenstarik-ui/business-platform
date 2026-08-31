# Интеллектуальная Обработка Документов (Document Intelligence Service)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор (Overview)

Document Intelligence Service — это микросервис в составе Business Platform, отвечающий за семантический анализ, классификацию документов, сопоставление сущностей (поставщиков, товаров) и машинное обучение на основе исправлений пользователей (Learning from corrections).
Сервис получает сырые извлеченные данные от OCR Pipeline и превращает их в структурированные бизнес-сущности (Invoice, Receipt).

> Обращения к моделям ИИ (LLM, vision, embeddings) сервис выполняет только через **AI Gateway** (`100-AI-GATEWAY.md`), а не напрямую к провайдеру: это обеспечивает единую маршрутизацию, privacy routing и учёт использования. Гибридный local/cloud-пайплайн (ADR-012) согласуется с политиками AI Gateway.

## 2. Архитектура сервиса (Architecture)

```mermaid
graph TD
    A[OCR Pipeline] -->|Extracted Data + Confidence| B(Document Intelligence Service)
    B --> C{Classification Engine}
    C -->|Purchase Invoice| D[Invoice Processing]
    C -->|Receipt| E[Receipt Processing]
    
    D --> F[Supplier Matching Engine]
    D --> G[Product Matching Engine]
    
    F --> H[(PostgreSQL: Master Data)]
    G --> H
    
    F --> I[Correction Learner]
    G --> I
    
    I --> J[(PostgreSQL: Machine Learning Data)]
```

## 3. Классификация документов (Document Classification)

Определение типа входящего документа производится на основе нескольких факторов:
1. Ключевые слова (Keywords)
2. Структура документа (наличие таблиц с товарами, наличие ИНН/КПП)
3. Источник поступления (например, чек из мобильного приложения)

Типы документов:
- `Purchase Invoice` (Входящая накладная / Счет-фактура)
- `Expense Receipt` (Кассовый чек расходов)
- `Sales Invoice` (Исходящий счет - редко в Inbox, но возможно для архива)
- `Bank Statement` (Банковская выписка)
- `Unknown` (Требует ручной классификации)

## 4. Алгоритмы сопоставления сущностей (Matching Algorithms)

### 4.1. Supplier Matching (Сопоставление контрагентов)
Поиск поставщика (Supplier) осуществляется по приоритетам:
1. **Точное совпадение (Exact Match):** ИНН, КПП, ОГРН, Регистрационный номер.
2. **IBAN / Bank Account:** Поиск по банковским реквизитам.
3. **Fuzzy String Matching (Нечеткий поиск):** Название компании, адрес. Используется алгоритм Levenshtein distance и триграммы (pg_trgm в PostgreSQL).
4. **AI/ML Predictions:** Если предыдущие шаги не дали уверенного результата, используется модель, обученная на исторических данных (например, определенный email отправителя часто связан с определенным поставщиком).

### 4.2. Product Matching (Сопоставление товаров/услуг)
Строки документов (Line Items) должны быть сопоставлены с каталогом (Product/Service).
1. **Vendor SKU Match:** Сопоставление артикула поставщика, если он ранее был привязан к нашему SKU.
2. **Barcode (EAN/UPC):** 100% уверенность.
3. **Fuzzy Description Match:** Поиск по наименованию (TF-IDF, векторные представления).
4. **Learning from Corrections:** Если пользователь вручную сопоставил "Бумага А4 Снегурочка" с товаром "Бумага офисная", система запоминает эту связь (Alias) для данного SupplierId.

## 5. Обучение на исправлениях (Learning from Corrections)

Система собирает обратную связь (Feedback Loop) от пользователей.
Когда статус документа переходит из `Needs Review` в `Approved`, сервис анализирует изменения:
- Какие поля были изменены?
- Какая связь (Product Mapping) была создана?

Эти данные записываются в таблицу `document_learning_aliases`, которая используется при следующей обработке документов от того же поставщика.

## 6. Шаблоны документов (Document Templates)

Для поставщиков, чьи форматы документов нестандартны или OCR ошибается, можно создать маппинг-шаблон (Template).
Шаблон привязывается к `SupplierId` и содержит координаты зон (Bounding Boxes) для ключевых полей, либо регулярные выражения (Regex) для извлечения данных из определенного блока текста.

## 7. Структура БД (PostgreSQL)

```sql
CREATE TABLE document_learning_aliases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    supplier_id UUID NOT NULL,
    entity_type VARCHAR(50) NOT NULL, -- 'PRODUCT', 'TAX_RATE'
    extracted_value TEXT NOT NULL,
    mapped_entity_id UUID NOT NULL,
    confidence_score FLOAT DEFAULT 1.0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX idx_doc_learning_tenant_supplier ON document_learning_aliases(tenant_id, supplier_id);
```

## 8. Provider abstraction и маршрутизация

`IDocumentRecognitionProvider` принимает immutable `DocumentVersion` reference и policy context, возвращает provider job id, pages, extracted fields/lines, geometry, confidence и diagnostics. Реализации:

- **Cloud OCR:** tenant разрешил передачу, region/data-processing policy соблюдена;
- **Local OCR:** self-hosted engine для on-premise/privacy workloads;
- **Desktop Runtime / Local Worker:** временный worker на пользовательском компьютере;
- **Local Node worker:** постоянно доступный edge worker без владения бизнес-данными.

Compute Job Router выбирает capability, locality, confidentiality, file size и SLA. Оркестрация использует общую `Job/Event Infrastructure` (transactional outbox + Redis/BullMQ, retry, DLQ); отдельный broker не создаётся. Provider timeout/retry не должен повторно создавать recognition result.

## 9. Confidence model

- `document_confidence` — агрегат для triage, но не заменяет field checks;
- `field_confidence` — 0..1 для каждого значения с page/bounding box/provider evidence;
- `line_confidence` — отдельно для каждой строки и её полей;
- `supplier_match_score` и `product_match_score` — отдельные explainable scores, не OCR confidence;
- score хранится вместе с model/provider/version и thresholds, действовавшими при решении.

Отсутствующий confidence имеет состояние `UNKNOWN`, а не числовой ноль. UI не скрывает low-confidence обязательные поля за высоким overall score.

## 10. Matching и обучение

Supplier matching использует tax id/registration number, bank details, normalized name/address и tenant alias. Product matching использует supplier SKU, barcode, normalized description, unit, pack conversion, price history и tenant alias. Auto-map разрешён только при единственном кандидате выше threshold и достаточном margin до второго кандидата.

Correction создаёт immutable `CorrectionRecord` с old/new value, reason, reviewer и evidence. Alias/learning suggestion активируется только после policy-defined количества подтверждений; глобальное обучение не смешивает tenant data.

## 11. Document lifecycle

`RECEIVED → HASHED → CLASSIFIED → RECOGNITION_QUEUED → RECOGNIZING → EXTRACTED → MATCHING → REVIEW_REQUIRED | READY_TO_POST → POSTED | REJECTED | FAILED`.

Повторная обработка создаёт новый `RecognitionRun`; исходный файл и прежние результаты не переписываются. Duplicate detection использует content hash, source identity, supplier/number/date/total fingerprint и near-duplicate review.

## 12. Human review и auto-post safety

Reviewer видит immutable original и extracted data side-by-side, field geometry, confidence, mapping explanations и math validation. Posting разрешён только если обязательные поля валидны, supplier/products mapped, math/tax/currency checks пройдены, duplicate отсутствует/разрешён, maker-checker соблюдён и destination period открыт.

Auto-post по умолчанию выключен. Tenant rule не может отключить hard safety checks; превышение monetary/risk threshold всегда требует человека.

## 13. API, errors, permissions и audit

- `POST /api/v1/documents/{id}/recognition-runs`, `GET .../{runId}`, `POST .../correct`, `/approve`, `/reject`, `/post`;
- errors: `OCR_PROVIDER_UNAVAILABLE`, `OCR_POLICY_DENIED`, `DOCUMENT_DUPLICATE`, `CONFIDENCE_BELOW_POLICY`, `MAPPING_AMBIGUOUS`, `MATH_VALIDATION_FAILED`, `POSTING_PERIOD_CLOSED`;
- permissions: `document.read`, `document.recognize`, `document.review`, `document.post`, `document.original.download`, `document.policy.manage`;
- audit фиксирует immutable document/version hash, provider/model version, route, scores, corrections, reviewer, decision policy и resulting business document id.

## 14. Acceptance criteria

- **Given** cloud processing запрещён tenant policy, **When** run создаётся, **Then** router выбирает compatible local/edge worker или возвращает `OCR_POLICY_DENIED` без отправки файла в cloud.
- **Given** повтор того же job id, **When** provider callback приходит снова, **Then** второй RecognitionRun/result не создаётся.
- **Given** обязательное поле low-confidence, **When** overall confidence высокий, **Then** auto-post остаётся запрещён.
- **Given** correction, **When** документ открыт позднее, **Then** доступны original value, corrected value, reason и reviewer.
