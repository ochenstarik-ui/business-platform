# Пайплайн Распознавания (OCR & Recognition)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор (Overview)

В данном документе описывается пайплайн извлечения текста (Optical Character Recognition - OCR) и структурирования данных из изображений и PDF-файлов.

> Если стадии распознавания используют облачные или локальные ИИ-модели, вызовы выполняются через **AI Gateway** (`100-AI-GATEWAY.md`) с соблюдением privacy routing (например, `LOCAL ONLY` для конфиденциальных документов), а не напрямую к провайдеру.

## 2. Архитектура OCR Pipeline

```mermaid
graph LR
    A[File Uploaded (S3)] --> B(Event trigger)
    B --> C[Preprocessing]
    C --> D[OCR Engine]
    D --> E[Text & Bounding Boxes]
    E --> F[Data Extraction Model]
    F --> G[Extracted JSON]
    G --> H[Math & Rule Validation]
    H --> I[Update Inbox Document]
```

### 2.1 Preprocessing (Предобработка)
- Конвертация PDF в изображения.
- Binarization (черно-белое).
- Deskew (выравнивание наклона).
- Noise removal (удаление шумов).

### 2.2 OCR Engine
Извлечение сырого текста с координатами (Bounding Boxes). Используется облачный провайдер (например, Google Cloud Document AI, AWS Textract) или локальный воркер (Tesseract / EasyOCR) в зависимости от настроек развертывания (см. ADR-012).

### 2.3 Data Extraction
Извлечение специфичных полей:
- **Header Level:** Номер документа, Дата, ИНН Поставщика, Имя Поставщика, Итоговая сумма, Сумма НДС.
- **Line Item Level:** Наименование товара, Количество, Цена за единицу, Сумма строки, Ставка НДС.

Каждое извлеченное поле сопровождается `confidence_score` (от 0.0 до 1.0).

## 3. Математическая проверка (Math Validation)

После извлечения система применяет жесткие математические правила для кросс-валидации данных:
1. `Line Amount` = `Quantity` * `Unit Price` (± погрешность округления).
2. `Total Amount` = Сумма всех `Line Amount`.
3. `Total Tax` = Сумма всех налогов по строкам.

Если OCR распознал `Quantity = 10`, `Price = 5`, а `Line Amount = 60`, система помечает строку красным (Math Error) и понижает общий Confidence Score документа, отправляя его в `Needs Review`.

## 4. UI проверки (Review UI - Side-by-Side)

Интерфейс `Needs Review` (Split View):
- **Левая панель:** PDF-документ или изображение с возможностью зума. При клике на поле справа, на изображении подсвечивается Bounding Box (Highlight), откуда были извлечены данные.
- **Правая панель:** Форма редактирования документа. Поля с низким Confidence Score (< 0.8) подсвечиваются желтым. Математические ошибки подсвечиваются красным.

Пользователь может:
- Вручную исправить значение.
- Нажать на Bounding Box на картинке, чтобы перезаписать значение в поле.

## 5. Правила автоматического утверждения (Auto-approval Rules)

Tenant может настроить правила, при которых документ переходит в `Auto Approved` минуя ручную проверку:
1. Overall Confidence Score > 0.95.
2. Все обязательные поля извлечены.
3. Supplier Mapped (контрагент успешно сопоставлен).
4. All Line Items Mapped (все товары сопоставлены).
5. Math Validation Passed (математика сходится до копейки).
6. Сумма документа ниже tenant policy threshold в базовой валюте; Core не содержит лимит или валюту конкретной страны.

Даже при выполнении tenant rules auto-approval/auto-post запрещены при duplicate suspicion, неизвестном confidence обязательного поля, неоднозначном supplier/product matching, закрытом периоде или requirement maker-checker. Подробный lifecycle, provider routing и audit определены в `61-DOCUMENT-INTELLIGENCE.md`.

## 6. Field contract

Каждое extracted field содержит canonical field name, raw text, normalized value/type, page, bounding box/polygon, confidence 0..1 или `UNKNOWN`, provider/model version и validation messages. Line item дополнительно содержит supplier SKU, quantity/unit, unit price/amount в minor units, tax evidence и mapping candidates.

## 7. Failure handling

- transient provider/network error → exponential retry;
- unsupported/encrypted/corrupt file → terminal failure с user-facing reason;
- low confidence/mapping ambiguity → `REVIEW_REQUIRED`, не retry storm;
- provider callback проверяется signature, tenant/run identity и idempotency key;
- exhausted retry → DLQ и operational alert; пользователь может инициировать новый run после устранения причины.
