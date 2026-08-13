# Интеллектуальная Обработка Документов (Document Intelligence Service)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор (Overview)

Document Intelligence Service — это микросервис в составе Business Platform, отвечающий за семантический анализ, классификацию документов, сопоставление сущностей (поставщиков, товаров) и машинное обучение на основе исправлений пользователей (Learning from corrections).
Сервис получает сырые извлеченные данные от OCR Pipeline и превращает их в структурированные бизнес-сущности (Invoice, Receipt).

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
