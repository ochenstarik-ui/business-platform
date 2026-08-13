# Спецификация подсистемы CRM

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

## Обзор и архитектурные принципы

Подсистема **CRM** (Customer Relationship Management) является ключевым компонентом Business Platform. Она построена поверх **Core** и **Entity Engine**, что обеспечивает максимальную гибкость и возможность кастомизации. 

Главный принцип: **единое ядро платформы**. Сущности (Product, Customer, Order) разделяются между ВСЕМИ модулями. Дефолтные сущности CRM — это стартовые шаблоны, а не жесткие ограничения. Система полностью настраивается через **CRM Builder**.

### Технологический стек
- Backend: TypeScript, Node.js (API-first)
- База данных: PostgreSQL (multi-tenant SaaS + on-premise)
- Frontend: React

## Основные сущности

### Lead (Лид)
Потенциальный клиент или сделка до момента квалификации.
- **Source**: веб-формы, ручной ввод, импорт, API, email, телефония, социальные сети.
- **Fields**: `id`, `name`, `email`, `phone`, `company`, `source`, `utm_source`, `utm_medium`, `utm_campaign`, `status`, `assigned_to`, `score`, `created_at`, `updated_at`.
- **Statuses**: `new`, `contacted`, `qualified`, `unqualified`, `converted`.
- **Lead scoring**: Настраиваемые правила скоринга (начисления баллов за определенные действия).
- **Duplicate detection**: Поиск дублей по email, телефону, связке имя + компания.
- **Conversion**: Процесс конвертации лида генерирует 3 новые сущности: `Contact` + `Company` + `Deal`.

### Contact (Контакт)
Физическое лицо, представитель компании или самостоятельный клиент.
- **Personal info**: `first_name`, `last_name`, `email`, `phone`, `mobile`, `position`, `birthday`.
- **Relations**: Связь с `Company` (много контактов к одной компании).
- **Social profiles**: LinkedIn, Telegram, WhatsApp.
- **Customization**: Теги, кастомные поля.
- **History**: Единая история коммуникаций (все email, звонки, встречи из любых каналов).
- **Linked entities**: `Deals[]`, `Orders[]`, `Tasks[]`.
- **Compliance**: Поля для управления согласиями (GDPR/consent management).

### Company (Компания)
Юридическое лицо, контрагент.
- **Fields**: `id`, `name`, `legal_name`, `inn` (tax_id), `industry`, `size`, `website`, `description`, `annual_revenue`, `employee_count`.
- **Relations**: Адрес (связь с сущностью `Address`), `Contacts[]` (сотрудники), `Deals[]`, `Orders[]`, `Tasks[]`.
- **Ownership**: `assigned_manager`.

### Deal (Сделка)
Процесс продажи.
- **Fields**: `id`, `title`, `pipeline_id`, `stage_id`, `assigned_to`, `amount` (тип Money, хранение в центах), `currency`, `expected_close_date`, `probability` (ручная установка или автоматическая от стадии).
- **Status**: `open`, `won`, `lost`.
- **Relations**: `contact_id`, `company_id`, `lost_reason_id`.
- **Quote**: Список товаров/услуг (`Products/services`) с указанием количества и цен.
- **Timeline**: Активности, задачи, файлы, комментарии.

## Pipeline & Stages (Воронки и Стадии)
- Поддержка нескольких воронок продаж (`Pipeline`) для одного тенанта.
- **PipelineStage**: `id`, `pipeline_id`, `name`, `order`, `win_probability`, `color`, `is_won_stage`, `is_lost_stage`.
- **UI/UX**: Канбан-доска с поддержкой Drag-and-drop.
- **Analytics**: Отслеживание времени нахождения на каждой стадии (`Stage duration tracking`).
- **Automations**: Автоматизации, специфичные для стадий (смена ответственного, отправка email и т.д.).

## Activities & Tasks

### Activities (Активности)
Зафиксированные события взаимодействия.
- **Types**: `call`, `meeting`, `email_sent`, `email_received`, `note`, `whatsapp`, `telegram`, `sms`.
- **Relations**: Полиморфная связь с `Contact`, `Company`, `Deal`, `Order`.
- **Fields**: `outcome`, `duration`, `scheduled_at`, `completed_at`.
- Интеграция с модулем Communications.

### Task (Задачи в контексте CRM)
Планируемые действия.
- **Relations**: Связь с `Contact`, `Company`, `Deal`.
- **Types**: `call_back`, `follow_up`, `send_proposal`, `meeting`, `other`.
- **Fields**: `due_date`, `priority`, `assigned_to`, `completion_notes`.

## Аналитика и Прогнозирование

### Sales Forecast (Прогноз продаж)
- Формула: `Deal amount × probability`.
- Группировки: по стадии, менеджеру, периоду.
- Сравнение: Forecast vs Actual.

### CRM Analytics
- **Funnel conversion rates**: Конверсия воронки на каждом этапе.
- **Average deal cycle**: Средний цикл сделки.
- **Win/loss analysis**: Анализ причин отказов.
- **Manager performance**: Эффективность работы менеджеров.
- **Lead source performance**: Окупаемость и качество источников лидов.

## События (Events)
Система генерирует события для интеграции с другими модулями и запуска автоматизаций:
- `lead.created`
- `lead.converted`
- `deal.created`
- `deal.stage_changed`
- `deal.won`
- `deal.lost`

## Диаграммы

### CRM ER Diagram

```mermaid
erDiagram
    Lead {
        uuid id PK
        string name
        string email
        string status
        int score
    }
    Company {
        uuid id PK
        string name
        string tax_id
        uuid assigned_manager FK
    }
    Contact {
        uuid id PK
        string first_name
        string last_name
        string email
        uuid company_id FK
    }
    Deal {
        uuid id PK
        string title
        uuid pipeline_id FK
        uuid stage_id FK
        int amount_cents
        string status
        uuid contact_id FK
        uuid company_id FK
    }
    Pipeline {
        uuid id PK
        string name
    }
    PipelineStage {
        uuid id PK
        uuid pipeline_id FK
        string name
        int order
        int win_probability
    }
    Activity {
        uuid id PK
        string type
        uuid entity_id
        string entity_type
    }
    Task {
        uuid id PK
        string type
        datetime due_date
    }

    Company ||--o{ Contact : "has many"
    Company ||--o{ Deal : "has many"
    Contact ||--o{ Deal : "has many"
    Pipeline ||--|{ PipelineStage : "contains"
    PipelineStage ||--o{ Deal : "currently in"
    Deal ||--o{ Activity : "has"
    Contact ||--o{ Activity : "has"
    Deal ||--o{ Task : "has"
```

### Deal State Machine

```mermaid
stateDiagram-v2
    [*] --> Open
    
    state Open {
        [*] --> New
        New --> Qualification
        Qualification --> Proposal
        Proposal --> Negotiation
        Negotiation --> Proposal : Revise
    }
    
    Open --> Won : Win Deal (Deal.Won event)
    Open --> Lost : Lose Deal (Deal.Lost event)
    
    Won --> [*]
    Lost --> [*]
```
