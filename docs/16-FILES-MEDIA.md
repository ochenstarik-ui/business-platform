# Подсистема Files & Media

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Подсистема управления файлами и медиа-контентом предоставляет централизованное API для загрузки, хранения, обработки и доставки файлов для всех модулей Business Platform.

## 1. Уровень абстракции хранилища (Storage Abstraction Layer)

Для обеспечения гибкости развертывания (SaaS и On-premise) используется паттерн "Адаптер" (Storage Abstraction Layer) через интерфейс `FileStorage`. Запрещается жесткое кодирование провайдера хранилища в бизнес-логике.

Доступные адаптеры:
- `LocalAdapter`: Хранение файлов в локальной файловой системе (используется для development-среды и изолированных on-premise инсталляций).
- `S3Adapter`: Интеграция с AWS S3, MinIO, Cloudflare R2, Yandex Object Storage. Используется по умолчанию в SaaS-среде.

## 2. Сущность File

Центральная сущность для управления любым загруженным ассетом.

**Схема данных:**
- `id` (ULID): Уникальный идентификатор файла.
- `tenant_id` (UUID): Идентификатор тенанта (изоляция данных).
- `original_name` (String): Исходное имя загруженного файла.
- `storage_path` (String): Относительный путь в хранилище.
- `mime_type` (String): Тип содержимого (например, `image/jpeg`).
- `size` (Integer): Размер файла в байтах.
- `hash` (String): SHA256-хеш файла (используется для дедупликации и проверки целостности).
- `created_by` (UUID): ID пользователя, загрузившего файл.
- `created_at` (Timestamp): Время загрузки.
- `is_public` (Boolean): Флаг публичного доступа.
- `access_level` (Enum): `public`, `private`, `authenticated`, `signed_url`.
- `folder_id` (ULID): ID папки в Media Library (опционально).
- `tags` (Array<String>): Теги для поиска.
- `metadata` (JSONB): Дополнительные метаданные (EXIF, dimensions для изображений).
- `virus_scan_status` (Enum): `pending`, `clean`, `infected`, `error`.
- `processing_status` (Enum): `pending`, `processing`, `done`, `error` (для медиафайлов).

## 3. Полиморфные связи (File References)

Любая сущность платформы может иметь прикрепленные файлы без изменения схемы самой сущности.

**Таблица `entity_files`:**
- `file_id` (ULID): Ссылка на таблицу файлов.
- `entity_type` (String): Имя сущности (например, `Product`, `Order`, `Contact`).
- `entity_id` (UUID/ULID): Идентификатор связанной сущности.
- `purpose` (String): Назначение файла (например, `avatar`, `attachment`, `document`).

## 4. Процесс загрузки (Upload Process)

```mermaid
sequenceDiagram
    participant Client
    participant API as API (Business Platform)
    participant Storage as S3 / Local
    participant Worker as Background Jobs
    
    Client->>API: POST /api/v1/files/upload-url (metadata)
    API->>API: Check permissions & quotas
    API-->>Client: Return Presigned S3 URL / Direct URL
    Client->>Storage: PUT file directly to Storage
    Storage-->>Client: Success (200 OK)
    Client->>API: POST /api/v1/files/confirm (storage_path)
    API->>API: Create File Record (status: pending)
    API-->>Client: File Entity JSON
    API->>Worker: Enqueue Virus Scan Job
    API->>Worker: Enqueue Image Processing Job
```

## 5. Обработка изображений (Image Processing)

Платформа автоматически оптимизирует загружаемые изображения.
- **Форматы:** Автоматическая генерация WebP и AVIF версий.
- **Размеры (Responsive sizes):**
  - `thumbnail` (150x150, crop)
  - `small` (ширина 320px)
  - `medium` (ширина 640px)
  - `large` (ширина 1280px)
  - `original` (исходный файл)
- **Lazy Transformations:** Ресайз происходит асинхронно или on-the-fly при первом запросе (с кэшированием в CDN/Storage).
- **Метаданные:** Извлечение EXIF-данных, расчет dimensions (width/height), генерация доминирующего color palette (для blurhash/placeholders).

```mermaid
graph TD
    A[Upload Confirmed] --> B{Is Image?}
    B -- Yes --> C[Extract EXIF & Metadata]
    C --> D[Save to JSONB metadata]
    D --> E[Generate WebP/AVIF Original]
    E --> F[Generate Thumbnail 150x150]
    F --> G[Mark Processing Status: done]
    B -- No --> H[Skip Image Processing]
```

## 6. Media Library (Медиабиблиотека)

Управление файлами пользователя/тенанта:
- **Структура:** Дерево папок (`folder_id` ссылается на сущность `MediaFolder`).
- **Поиск:** Поиск по `original_name`, `mime_type`, `tags`.
- **Массовые операции (Bulk):** Перемещение между папками, удаление, добавление тегов.
- **Usage tracking:** Отслеживание ссылок в `entity_files` для предупреждения при удалении.
- **Orphan detection:** Периодический background job для выявления файлов, на которые нет ссылок ни в одной сущности.

## 7. Управление доступом (Access Control)

- **Public files:** Доступны через прямой URL CDN (например, логотипы, товары).
- **Private files:** Доступны только через временные подписанные URL (Time-limited Signed URLs, по умолчанию 1 час).
- **API Check:** Запрос на генерацию Signed URL проходит проверку пермиссий пользователя (row-level security/policies) перед выдачей.

## 8. Версионирование (Versioning)

- Поддержка загрузки новой версии существующего файла.
- Хранение истории версий (таблица `file_versions`).
- Возможность отката (Revert) к предыдущей версии.

## 9. Квотирование (Quotas)

На уровне тенанта (зависит от тарифного плана SaaS):
- `storage_quota`: Максимальный объем дискового пространства.
- `file_count_quota`: Ограничение на количество файлов.
- `max_file_size`: Максимальный размер загрузки одного файла.

## 10. Доставка контента (CDN)

- Префиксы URL маршрутизируются через CDN с изоляцией по тенантам (`https://cdn.business-platform.com/{tenant_id}/...`).
- Установка Cache-Control заголовков (max-age=31536000, immutable) для публичных файлов.
- Инвалидация кэша CDN при обновлении версии файла.

## 11. Антивирусная проверка (Virus Scanning)

- Интеграция с ClamAV через API или локальный демон.
- При загрузке файл помечается `virus_scan_status = pending`.
- Зараженные файлы перемещаются в Quarantine bucket (или удаляются), статус `infected`.
- Отправка уведомления администратору тенанта об обнаружении зараженного файла.
