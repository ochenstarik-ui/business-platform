# 55 — Module Monetization & Packaging

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

> **Связанные документы:** [53-ENTITLEMENT-ENGINE](./53-ENTITLEMENT-ENGINE.md) · [54-MODULE-LIFECYCLE](./54-MODULE-LIFECYCLE.md) · [34-MODULE-SYSTEM](./34-MODULE-SYSTEM.md) · [45-LICENSING](./45-LICENSING.md)

## 1. Core Platform — состав

Core Platform — это фундамент системы. Он не продаётся как отдельный бизнес-модуль. Стоимость Core включена в любую подписку.

Core Platform включает следующие технические возможности:

| Компонент | Описание |
|---|---|
| Organizations / Tenants | Мультитенантная изоляция |
| Users & Authentication | Пользователи, авторизация, SSO, 2FA |
| Employees | Базовый справочник сотрудников |
| Roles & Permissions | RBAC + ABAC система прав |
| Entity Engine | Движок сущностей (JSONB custom fields) |
| Configuration Engine | Field Builder, Card Builder, View Engine |
| View Engine | Универсальные списки, фильтры, сохранённые представления |
| Files & Media | Хранилище файлов (S3/MinIO) |
| Audit Log | Журнал всех изменений |
| Event Bus | Внутренняя шина событий (Outbox + BullMQ) |
| Notifications | Email, in-app, push уведомления |
| Search | Полнотекстовый поиск (PostgreSQL FTS) |
| REST API | API v1 с OpenAPI 3.1 |
| Webhook Engine | Исходящие webhooks |
| Background Jobs | Планировщик фоновых задач |
| Integration Framework | Базовый фреймворк интеграций |
| Settings | Административные настройки |
| Localization | Мультиязычность (RU, EN, и др.) |
| Feature Flags | Технические флаги разработчиков |
| Module Runtime | Загрузка и управление модулями |
| Licensing Engine | Entitlement Engine |
| Product Catalog (Internal) | Базовый справочник товаров и услуг |
| Customer Engine (Internal) | Базовая сущность клиента |
| Order Engine (Internal) | Базовая модель заказа |

## 2. Commercial Modules

| ID | Название | Описание |
|---|---|---|
| `crm` | CRM | Лиды, контакты, компании, сделки, пайплайны |
| `crm-builder` | CRM Builder | Кастомные pipeline stages, industry templates |
| `cms` | CMS | Управление контентом, страницы, блоки |
| `commerce` | Commerce | Интернет-магазин, каталог, корзина, витрины |
| `inventory` | Inventory | Складской учёт, остатки, движения |
| `procurement` | Procurement | Закупки, поставщики, заявки, приходы |
| `production` | Production | Производство, BOM, производственные заказы |
| `pos` | POS | Кассовое приложение, смены, чеки |
| `delivery` | Delivery | Доставка, курьеры, зоны, маршруты |
| `finance` | Finance | Финансы, платежи, расходы, управленческий учёт |
| `banking` | Banking & Reconciliation | Автосверка, банковские транзакции, корпоративные карты |
| `tax` | Tax Engine | Налоговый учёт, пакеты налогов, декларации |
| `attendance` | Time & Attendance | Контроль доступа, СКУД, учет времени, биометрия |
| `tasks` | Tasks & Projects | Задачи, проекты, Kanban, Gantt |
| `marketing` | Marketing | Акции, промокоды, email-маркетинг, сегменты |
| `communications` | Communications | WhatsApp, Telegram, чаты, звонки |
| `analytics` | Advanced Analytics | Расширенная аналитика, отчёты, дашборды |
| `hr` | HR | Расширенный HR, отпуска, KPI, найм |
| `messenger` | Messenger | Корпоративный чат, каналы, треды |
| `drive` | Drive | Файловое хранилище, совместный доступ |
| `mail` | Business Mail | Почтовые ящики, привязка писем к сущностям CRM |
| `knowledge-base` | Knowledge Base | Пространства, категории, статьи базы знаний |
| `document-intelligence` | Document Intelligence | Document Inbox, OCR, извлечение полей, human review |
| `telephony` | Telephony | Внутренняя и внешняя телефония, АТС |
| `local_node` | Local Node / Edge | Развертывание локальных серверов (Mini PC) в филиалах |

**Список расширяемый** через Module Marketplace.

### 2.1 Add-on внутри модулей

Часть подсистем продаётся не отдельным модулем, а расширением существующего: иначе клиент вынужден покупать целый модуль ради одной возможности.

| Add-on | Внутри модуля | Что даёт |
|---|---|---|
| `banking.advanced-reconciliation` | `banking` | автосопоставление со скорингом кандидатов, частичные оплаты, распределение «многие ко многим» |
| `tax.packs` | `tax` | подключаемые пакеты правил конкретной юрисдикции |
| `attendance.access-control` | `attendance` | СКУД: зоны, точки прохода, политики доступа, биометрия |
| `local_node.ai-profile` | `local_node` | локальные OCR и распознавание на узле с GPU |

Правило каталога: позиция существует тогда, когда возможность можно включить и выключить независимо. Если этого сделать нельзя, она входит в состав модуля и отдельной строкой не продаётся.

## 3. Start Small → Grow

Фундаментальный принцип коммерческой модели:

```
 День 1:   Core + CRM
 Месяц 3:  Core + CRM + Inventory
 Месяц 8:  Core + CRM + Inventory + POS
 Год 2:    Core + CRM + Inventory + POS + Finance + Production
```

Каждое подключение нового модуля:
- Не требует переустановки платформы
- Не требует переноса данных
- Не создаёт дублирование клиентов или товаров
- Не требует новой авторизации
- Всё работает в единой платформе с общими пользователями и правами

## 4. Feature Editions (внутри модуля)

### CRM

| Feature | Basic | Pro |
|---|---|---|
| Клиенты, Контакты, Компании | ✅ | ✅ |
| Лиды | ✅ | ✅ |
| Сделки + 1 pipeline | ✅ | ✅ |
| Множество pipelines | ❌ | ✅ |
| Автоматизации | ❌ | ✅ |
| Кастомные сущности | ❌ | ✅ |
| Field-level permissions | ❌ | ✅ |
| Расширенные отчёты | ❌ | ✅ |
| AI-ассистент | ❌ | Add-on |
| Пользователей (max) | 5 | 50 |

### Commerce

| Feature | Basic | Pro |
|---|---|---|
| Товары и каталог | ✅ | ✅ |
| Один сайт | ✅ | ✅ |
| Несколько сайтов | ❌ | ✅ |
| Промокоды | ❌ | ✅ |
| Мультивалютность | ❌ | ✅ |
| Advanced SEO tools | ❌ | ✅ |

### Inventory

| Feature | Standard | Advanced |
|---|---|---|
| Один склад | ✅ | ✅ |
| Несколько складов | До 3 | Unlimited |
| Серийные номера | ❌ | ✅ |
| Партионный учёт | ❌ | ✅ |
| Расширенная аналитика | ❌ | ✅ |

## 5. Add-Ons

| Add-on ID | Название | К каким модулям |
|---|---|---|
| `ai-assistant` | AI Ассистент | CRM, Analytics, любой |
| `advanced-analytics` | Advanced Analytics | Все модули |
| `whatsapp` | WhatsApp Business | CRM, Communications |
| `telephony` | Телефония/АТС | CRM, Communications |
| `advanced-automation` | Расширенные автоматизации | Все модули |
| `extra-storage` | Дополнительное хранилище | Core |
| `extra-pos-terminal` | Дополнительная касса | POS |
| `extra-website` | Дополнительный сайт | CMS, Commerce |
| `api-high-limits` | Увеличенные лимиты API | Core |
| `email-marketing` | Email-маркетинг | Marketing |
| `sms` | SMS уведомления | Core, Marketing |
| `advanced-drive-connectors` | Advanced Drive Connectors | Drive, Core |

Document Intelligence вынесен из этого списка в самостоятельный модуль (§2): он владеет собственными сущностями — Document Inbox, результатами распознавания и очередью ручной проверки, — а add-on по определению их не заводит.

## 6. Bundles

Aрхитектурно Bundle — это предустановленный набор entitlements. Технически это отдельные модули.

### Sales Bundle
`CRM Pro + Marketing + Communications`
- Продажи, воронка, коммуникации с клиентами
- Аудитория: B2B компании, агентства

### Retail Bundle
`Commerce + Inventory + POS`
- Интернет-магазин + склад + касса
- Аудитория: Розничная торговля

### Restaurant Bundle
`POS + Inventory + Production + Delivery`
- Касса, склад, производство, доставка
- Аудитория: Рестораны, кафе, доставка еды

### Service Bundle
`CRM + Tasks + Finance + Communications`
- Клиенты, задачи, деньги, коммуникации
- Аудитория: Сервисные компании, консалтинг

### eCommerce Bundle
`CMS + Commerce + Marketing + Analytics`
- Контент, магазин, маркетинг, аналитика
- Аудитория: Digital-бизнес, маркетплейсы

### Manufacturing Bundle
`Inventory + Production + Procurement + Finance`
- Склад, производство, закупки, финансы
- Аудитория: Производственные компании

## 7. Monetization Matrix

| Module | Core Dep | Required Deps | Optional Integrations | Licensing Unit | Usage Limits |
|---|---|---|---|---|---|
| **CRM** | ✅ | — | Commerce, Finance, Tasks, Delivery | Per user / Per org | users.max, pipelines.max, custom_entities.max |
| **CRM Builder** | ✅ | CRM | — | Bundled with CRM Pro | — |
| **CMS** | ✅ | — | Commerce | Per website | websites.max, pages.max |
| **Commerce** | ✅ | product-catalog | CRM, Inventory, Marketing | Per org | websites.max, products.max |
| **Inventory** | ✅ | product-catalog | Procurement, Production, Commerce, Finance | Per org | warehouses.max |
| **Procurement** | ✅ | product-catalog | Inventory, Finance | Per org | — |
| **Production** | ✅ | Inventory, product-catalog | Procurement, Finance | Per org | — |
| **POS** | ✅ | product-catalog, order-engine, payment-engine | CRM, Inventory, Finance | Per terminal | terminals.max |
| **Delivery** | ✅ | — | CRM, Commerce, POS | Per org | couriers.max |
| **Finance** | ✅ | — | CRM, Commerce, Inventory, POS, Procurement | Per org | — |
| **Tasks** | ✅ | — | CRM, Production | Per user | users.max |
| **Marketing** | ✅ | — | CRM, Commerce | Per org | contacts.max, emails.monthly |
| **Communications** | ✅ | — | CRM | Per org | messages.monthly |
| **Analytics** | ✅ | — | All modules | Per org | reports.max, data_retention_days |
| **HR** | ✅ | employee-engine | Tasks, Finance | Per employee | employees.max |

## 8. Dependency Graph

```mermaid
graph TD
    CORE["⚙️ Core Platform"] --> PC["📦 Product Catalog<br/>(Internal)"]
    CORE --> OE["🛒 Order Engine<br/>(Internal)"]
    CORE --> CE["👤 Customer Engine<br/>(Internal)"]
    CORE --> PE["💳 Payment Engine<br/>(Internal)"]
    CORE --> EE["👥 Employee Engine<br/>(Internal)"]

    PC --> INVENTORY["🏭 Inventory"]
    PC --> POS["🖥️ POS"]
    PC --> COMMERCE["🛍️ Commerce"]
    PC --> PROCUREMENT["📋 Procurement"]
    PC --> PRODUCTION["🔧 Production"]

    OE --> POS
    OE --> COMMERCE
    PE --> POS
    CE --> CRM["👥 CRM"]

    CORE --> CRM
    CORE --> CMS["📝 CMS"]
    CORE --> FINANCE["💰 Finance"]
    CORE --> TASKS["✅ Tasks"]
    CORE --> MARKETING["📣 Marketing"]
    CORE --> COMMUNICATIONS["💬 Communications"]
    CORE --> DELIVERY["🚚 Delivery"]
    CORE --> ANALYTICS["📊 Analytics"]
    EE --> HR["👤 HR"]

    INVENTORY -.->|optional| PROCUREMENT
    INVENTORY -.->|optional| PRODUCTION
    INVENTORY -.->|optional| COMMERCE
    INVENTORY -.->|optional| FINANCE
    PROCUREMENT -.->|optional| FINANCE
    PRODUCTION -.->|optional| PROCUREMENT
    CRM -.->|optional| COMMERCE
    CRM -.->|optional| FINANCE
    CRM -.->|optional| TASKS
    CRM -.->|optional| DELIVERY
    CRM -.->|optional| MARKETING
    CRM -.->|optional| COMMUNICATIONS
    POS -.->|optional| CRM
    POS -.->|optional| INVENTORY
    POS -.->|optional| FINANCE
    COMMERCE -.->|optional| MARKETING
    ANALYTICS -.->|optional| CRM
    ANALYTICS -.->|optional| COMMERCE
    ANALYTICS -.->|optional| INVENTORY
    ANALYTICS -.->|optional| FINANCE
    TASKS -.->|optional| PRODUCTION

    style CORE fill:#1a1a2e,color:#e0e0e0
    style PC fill:#16213e,color:#e0e0e0
    style OE fill:#16213e,color:#e0e0e0
    style CE fill:#16213e,color:#e0e0e0
    style PE fill:#16213e,color:#e0e0e0
    style EE fill:#16213e,color:#e0e0e0
    style CRM fill:#0f3460,color:#e0e0e0
    style COMMERCE fill:#0f3460,color:#e0e0e0
    style INVENTORY fill:#0f3460,color:#e0e0e0
    style POS fill:#0f3460,color:#e0e0e0
    style FINANCE fill:#0f3460,color:#e0e0e0
    style PRODUCTION fill:#0f3460,color:#e0e0e0
```

Солидные стрелки = **hard dependency**. Пунктирные стрелки = **optional integration**.

### Правила DAG
1. Граф ациклический — циклические зависимости запрещены
2. Глубина: max 3 уровня от Core
3. Internal Capabilities зависят только от Core
4. Commercial Modules зависят от Core + Internal Capabilities
5. Optional integrations не создают обязательных зависимостей
