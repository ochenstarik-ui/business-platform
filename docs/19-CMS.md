# Архитектура подсистемы CMS (Content Management System)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор подсистемы

CMS в Business Platform спроектирована как полноценная интегрированная подсистема платформы (full platform subsystem), а не просто изолированный инструмент для создания веб-страниц. 
Базовый архитектурный принцип — переиспользование платформенного ядра (unified platform core). CMS не дублирует функционал, а опирается на общие сервисы:
*   **Управление файлами (Files):** единое хранилище ассетов, изображений и документов.
*   **Ядро сущностей (Entity Engine):** используется для определения структуры кастомных типов контента.
*   **Авторизация и роли (User/Permission system):** единый IAM для управления доступом к контенту, черновикам и модерации.
*   **Уведомления (Notification):** оповещения о публикации, отправке форм или необходимости ревью.

Архитектура следует паттерну Modular Monolith (с готовностью к выносу в отдельные микросервисы). База данных — PostgreSQL. Стек: Node.js/TypeScript (Backend), React (Frontend).

---

## 2. Content Engine (Ядро управления контентом)

Content Engine отвечает за структуру, хранение и жизненный цикл текстового и мультимедийного контента.

### 2.1. Типы контента (ContentType)
*   **Свойства сущности `ContentType`**: `id`, `tenant_id`, `name`, `slug`, `icon`, `field_definitions[]`, `statuses[]`, `templates`
*   **Встроенные типы контента (Built-in)**:
    *   `Page` — статические и системные страницы.
    *   `Post` — записи блога с хронологией и авторами.
    *   `LandingPage` — целевые страницы, жестко привязанные к Page Builder.
*   **Пользовательские типы контента (Custom)**: Динамически создаваемые типы (например, Portfolio, News, FAQ, Team). Структура данных для них генерируется через Entity Engine.

### 2.2. Жизненный цикл и версионирование
*   **Статусы контента**: `draft` (черновик), `review` (на модерации), `scheduled` (запланирован), `published` (опубликован), `archived` (в архиве).
*   **Система ревизий (Revision system)**: Каждое сохранение сущности создает иммутабельную ревизию (snapshot) в таблице `content_revisions`. Поддерживается мгновенный откат (rollback) к любой предыдущей версии.
*   **Автосохранение (Autosave)**: Сохранение state'а редактора каждые 30 секунд. Автосохранения пишутся во временное хранилище (Redis) до явного подтверждения или объединяются в минорную ревизию.
*   **Отложенная публикация (Scheduled publishing)**: Поле `publish_at` (timestamp). Background task (Cron job) проверяет наступление времени и переводит статус в `published`, инициируя сброс кэша.
*   **История изменений (Audit/History)**: Трекинг `user_id`, `timestamp` и diff'а изменений (что именно было изменено).

### Диаграмма: Жизненный цикл контента (Content Lifecycle)

```mermaid
stateDiagram-v2
    [*] --> draft: Create
    draft --> review: Submit for review
    review --> draft: Reject
    review --> scheduled: Approve (future date)
    review --> published: Approve (immediate)
    draft --> scheduled: Schedule (if has rights)
    draft --> published: Publish (if has rights)
    scheduled --> published: Chron job triggers (publish_at)
    published --> archived: Archive
    published --> draft: Unpublish
    archived --> draft: Restore
```

---

## 3. Система таксономий (Taxonomy System)

Универсальный механизм классификации контента и других сущностей (например, товаров).

*   **Сущность `TaxonomyType`**: `id`, `name`, `slug`, `is_hierarchical` (boolean), `content_types[]` (связь с типами контента).
*   **Встроенные таксономии**:
    *   `Category` (hierarchical = true) — древовидная структура (parent_id).
    *   `Tag` (hierarchical = false) — плоский список меток.
*   **Свойства Терминов (Term)**: Идентификаторы, привязанные к TaxonomyType. Включают расширенные метаданные: `description`, `image_id`, `seo_meta` (отдельные Title/Description для архивов).

---

## 4. Кастомные поля (Custom Fields) и связи

Использует инфраструктуру Entity Engine's `FieldDefinition` для расширения моделей без изменения схемы БД (хранение в JSONB или EAV в зависимости от индексируемости).

*   **Типы полей**: `text`, `rich_text`, `number`, `date`, `image`, `gallery`, `file`, `relation`, `repeater`.
*   **Repeater (Повторитель)**: Массив вложенных групп полей (идеально для слайдеров, списков преимуществ). Хранится как JSONB массив.
*   **Связи контента (Relationships)**: Поддержка связей Many-to-Many между любыми элементами контента (например, "Похожие статьи", "Связанные товары из Commerce"). Таблица связей `content_relations` (`source_id`, `target_id`, `relation_type`).

---

## 5. Медиа-библиотека (Media Library)

Полностью интегрирована с платформенной подсистемой Files.

*   **Оптимизация (On-the-fly & Upload)**: Автоматическая генерация WebP и AVIF. Создание отзывчивых размеров (responsive breakpoints: thumbnail, medium, large).
*   **Метаданные**: `alt_text` (критично для SEO и accessibility), `caption`, EXIF-данные.
*   **Организация**: Виртуальные папки (folder organization), тегирование файлов.
*   **UX**: Drag-and-drop загрузка, полнотекстовый поиск, фильтрация по типу медиа (изображения, видео, документы).

---

## 6. Формы и сбор данных (Forms)

Мощный конструктор форм для лидогенерации и обратной связи.

*   **Сущность `FormDefinition`**: `id`, `name`, `fields[]` (JSONB), `success_action` (redirect, message), `notifications[]`.
*   **Типы полей `FormField`**: `text`, `email`, `phone`, `number`, `textarea`, `select`, `checkbox`, `radio`, `file`, `date`, `hidden`, `captcha`, `step_break` (для многошаговых форм).
*   **Валидация**: Конфигурируемые правила `required`, `min/max`, `pattern` (RegEx), `custom_webhook` валидация.
*   **Логика (Conditional fields)**: Отображение/скрытие полей на основе значений других полей (встроенный expression evaluator на клиенте).
*   **Многошаговые формы**: Разбиение длинных форм с индикатором прогресса (progress indicator).
*   **Безопасность**: Нативная интеграция hCaptcha/reCAPTCHA v3. Невидимые honeypot поля для защиты от спама без ухудшения UX.
*   **Сущность `FormSubmission`**: Сохраняет `field_values`, `ip_address` (анонимизированный), `timestamp`, `user_agent`, `utm_parameters`.
*   **Действия (Actions)**: Триггерятся по событию `form.submitted`. Могут включать:
    *   Email уведомления администраторам/клиенту.
    *   Интеграцию с CRM (создание Lead/Contact).
    *   Вызов внешнего Webhook.
    *   Запуск платформенной Automation (workflow).

### Диаграмма: Поток обработки формы (Form Submission Flow)

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant API as CMS API
    participant DB as PostgreSQL
    participant E as Event Bus
    participant CRM as CRM Module
    participant N as Notification Svc

    U->>API: POST /api/forms/{id}/submit (payload)
    API->>API: Validate reCAPTCHA & Honeypot
    API->>API: Validate field schema (required, patterns)
    API->>DB: Insert FormSubmission (incl. UTMs, IP)
    DB-->>API: submission_id
    API->>E: Publish Event: form.submitted
    API-->>U: 200 OK (Success Action / Redirect URL)
    
    E->>CRM: Consume form.submitted
    CRM->>CRM: Create Lead/Contact based on mapping
    
    E->>N: Consume form.submitted
    N->>N: Format Email Template
    N->>External: Send Email to Admin
```

---

## 7. Всплывающие окна (Popup Builder)

Система управления конверсией и вовлечением.

*   **Сущность `PopupDefinition`**: Включает контент (интегрирован с Page Builder), правила отображения (display rules) и триггеры.
*   **Триггеры (Triggers)**: `time_delay` (через N секунд), `scroll_percentage` (скролл N%), `exit_intent` (увод курсора за пределы окна), `element_click` (клик по кнопке).
*   **Условия (Conditions)**: Точное или Regex совпадение `page_url`, тип устройства (mobile/desktop), `utm_source`, счетчик посещенных страниц (`visited_pages_count`).
*   **Частота (Frequency)**: `once_per_session`, `once_per_day`, `once_ever`, `always`.
*   **A/B Тестирование**: Разделение трафика между вариантами попапа (Variants).
*   **Аналитика**: Трекинг событий `popup.viewed`, `popup.converted` для расчета конверсии (CR).

---

## 8. SEO подсистема (Search Engine Optimization)

Глубокая интеграция SEO на уровне платформы.

*   **Метаданные (`SEOMeta`)**: Инъекция в любую сущность платформы (Content, Product, Category). Поля: `title`, `description`, `canonical_url`, `robots` (noindex/nofollow), `og:title`, `og:description`, `og:image`.
*   **SEO Шаблоны**: Генерация мета-тегов по паттернам с токенами: `{{title}} | {{site_name}}`, `Купить {{product.name}} по цене {{product.price}}`.
*   **Микроразметка (Schema.org)**: Автоматическая генерация JSON-LD для `Article`, `Product`, `BreadcrumbList`, `FAQPage`, `LocalBusiness`.
*   **Карта сайта (Sitemap)**: Динамическая XML sitemap с авто-пингом Google Search Console при обновлении контента. Поддержка sitemap index для больших сайтов.
*   **Система редиректов**: Управление правилами (`from_url` -> `to_url`), типы `301` (Permanent) и `302` (Temporary), поддержка Regex.
*   **Хлебные крошки (Breadcrumbs)**: Автогенерация на основе таксономий и иерархии страниц.
*   **Canonical URL**: Защита от дублей контента при использовании параметров фильтрации и пагинации.

---

## 9. Мультисайтовость (Multi-site Support)

Платформа поддерживает SaaS-модель (Multi-tenant). Внутри одного Tenant может быть множество сайтов.

*   **Сущность `Site`**: `id`, `tenant_id`, `domain` (с поддержкой SSL/TLS терминации), `locale`, `default_language`, `theme_id`.
*   **Общий пул контента (Shared content pool)**: Контент (например, товары или статьи) создается в рамках Tenant.
*   **Специфичная видимость**: Поле `site_visibility_ids[]` определяет, на каких сайтах доступен элемент.
*   **Изоляция настроек**: Индивидуальные настройки SEO, счетчиков аналитики (GTM, Pixel), меню навигации и футера для каждого сайта.

---

## 10. Локализация контента (Localization)

*   **Уровень локализации**: Перевод контента на уровне полей (Field-level translation). Одна сущность `Post`, но JSONB структура для мультиязычных полей: `{ "en": "Hello", "ru": "Привет" }`.
*   **Трекинг статуса**: Отслеживание того, какие языки переведены, а какие устарели (translation status).
*   **UX Редактора**: Side-by-side редактор (сравнение оригинала и перевода в двух колонках).
*   **SEO Локализация**: Автоматическая генерация тегов `<link rel="alternate" hreflang="x" href="..." />`.

---

## 11. Производительность (Performance & Delivery)

Архитектура доставки контента ориентирована на прохождение аудита Core Web Vitals в "Зеленой зоне".

*   **Кэширование страниц (Page Caching)**: Full-page cache (FPC) в Redis для анонимных пользователей. 
*   **Инвалидация кэша (Cache Invalidation)**: Smart tag-based инвалидация при обновлении контента (`ContentUpdate -> Purge tags: [post:123, category:5]`).
*   **CDN Интеграция**: Отдача всех медиафайлов и статики (JS/CSS) через географически распределенную CDN.
*   **Core Web Vitals**:
    *   **LCP**: Оптимизация Largest Contentful Paint за счет прелоада (preload) главного изображения и инлайнинга критического CSS (Critical CSS extraction).
    *   **CLS**: Предотвращение Cumulative Layout Shift за счет строгой фиксации width/height у изображений (резервирование места).
    *   **INP**: Отложенная загрузка (Defer) некритичного JavaScript, минификация и бандлинг ассетов.
*   **Lazy Loading**: Нативная поддержка `loading="lazy"` для всех изображений и iframe ниже линии сгиба (below the fold).
