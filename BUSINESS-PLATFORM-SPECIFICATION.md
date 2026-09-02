# Business Platform — мастер-спецификация

**Версия:** 3.1
**Статус:** Normative  
**Дата:** 2026-08-13  
**Владелец:** Product Owner  

## 0. Как читать документ

Спецификация имеет два уровня, и смешивать их нельзя:

- **Часть A — Целевая Business Platform.** Полная бизнес-экосистема. Всё перечисленное в части A — **утверждённое требование продукта**, а не набор возможных идей.
- **Часть B — Объём первой поставки (Pilot 1).** Что именно реализуется первым.

Функция из части A, отсутствующая в части B, имеет статус `Target Architecture: Required` + `Pilot 1: Deferred`. Это значит «будет реализовано позже», а не «возможно, не понадобится». Документы `docs/51–98` описывают подсистемы части A и несут баннер нормативного статуса; сводная классификация — в `docs/DOCUMENT-MAP.md`.

---

# ЧАСТЬ A — ЦЕЛЕВАЯ BUSINESS PLATFORM

## A.1 Назначение

Business Platform — модульная операционная платформа для малого и среднего бизнеса с едиными данными о клиентах, товарах, заказах, оплатах и остатках. Цель — заменить набор разрозненных систем одной, где клиент, товар и заказ существуют в единственном экземпляре.

## A.2 Состав целевой платформы

Все перечисленные подсистемы обязательны для целевой платформы. Столбец «Pilot 1» показывает очерёдность, а не необходимость.

### Ядро и платформенные механизмы

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Мультитенантность и изоляция | `08-MULTITENANCY` | Included |
| Безопасность и права | `09-SECURITY-ARCHITECTURE`, `10-PERMISSIONS` | Included |
| Entity Engine | `11-ENTITY-ENGINE` | Included |
| Event Engine | `12-EVENT-ENGINE` | Included |
| API и интеграции | `14-API-ARCHITECTURE`, `15-INTEGRATION-ARCHITECTURE` | Included / Deferred |
| Файлы, уведомления, поиск | `16`, `17`, `18` | Included |
| Design System и Branding Architecture | `37-DESIGN-SYSTEM`, `BRANDING-ARCHITECTURE` | Included |
| Configuration Engine | `51-CONFIGURATION-ENGINE`, `52-FIELD-TYPES-REFERENCE` | Deferred |
| Automation Engine | `13-AUTOMATION-ENGINE` | Deferred |
| Module System и Lifecycle | `34`, `54` | Deferred |
| Entitlement Engine и монетизация | `53`, `55`, `56`, `45-LICENSING` | Deferred |
| Marketplace | `35-MARKETPLACE` | Deferred |

### Бизнес-модули

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| CRM и CRM Builder | `22`, `23` | Included / Deferred |
| Commerce и каталог | `21-COMMERCE` | Included |
| Inventory | `24-INVENTORY` | Included |
| Finance | `29-FINANCE` | Included |
| Tasks & Projects | `30-TASKS-PROJECTS` | Included |
| Procurement, Production | `25`, `26` | Deferred |
| POS, Delivery | `27`, `28` | Deferred |
| Marketing, Communications | `31`, `32` | Deferred |
| Analytics | `33-ANALYTICS` | Deferred |
| CMS и Page Builder | `19`, `20` | Deferred |

### ИИ и агенты

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| AI Gateway и BYOAI | `100-AI-GATEWAY` | Deferred |
| Agent Framework и оркестрация | `101-AI-AGENT-FRAMEWORK` | Deferred |
| AI Business Team (аналитик, маркетолог) | `102-AI-BUSINESS-TEAM` | Deferred |

### CRM-слои и модули (ADR-017)

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Approval Engine | `103-APPROVAL-ENGINE` | Deferred |
| Customer 360 и Entity Timeline | `104-CUSTOMER-360` | Deferred |
| Unified Inbox | `105-UNIFIED-INBOX` | Deferred |
| Service Desk (Help Desk/SLA/Portal) | `106-SERVICE-DESK` | Deferred |
| Entity/Module Builder | `107-ENTITY-MODULE-BUILDER` | Deferred |
| Sales Intelligence | `108-SALES-INTELLIGENCE` | Deferred |

### Финансовый контур

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Banking Integration | `72-BANKING-INTEGRATION` | Deferred |
| Payment Reconciliation | `73-PAYMENT-RECONCILIATION` | Deferred |
| Business Cards | `74-BUSINESS-CARDS` | Deferred |
| Tax Engine, Tax Packs, налоговые регистры | `75`–`80` | Deferred |

### Документы и распознавание

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Document Intelligence | `61-DOCUMENT-INTELLIGENCE` | Deferred |
| Document Inbox | `62-DOCUMENT-INBOX` | Deferred |
| OCR | `63-OCR-DOCUMENT-RECOGNITION` | Deferred |

### Совместная работа

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Messenger, Drive, Calendar, Mail, Knowledge Base | `67`–`71` | Deferred |

### Клиенты и периферия

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Desktop Application и Desktop Runtime | `57-DESKTOP-ARCHITECTURE` | Deferred |
| Mobile (iOS, Android) | `58-MOBILE-ARCHITECTURE` | Deferred |
| Sync Engine, offline-режим | `59`, `65` | Deferred |
| Device Management | `64-DEVICE-MANAGEMENT` | Deferred |
| Access Control, Attendance, биометрия | `81`–`85` | Deferred |
| Hardware Integration Framework | `84-ACCESS-DEVICE-CONNECTORS` | Deferred |

### Развёртывание

| Подсистема | Документ | Pilot 1 |
|---|---|---|
| Server Deployment на Windows и Linux | `93`–`98` | Included в объёме SaaS |
| Local Node | `86`–`92` | Deferred |

## A.3 Инварианты целевой платформы

Действуют во всех подсистемах и на всех этапах, а не только в Pilot 1:

- `tenant_id` обязателен для tenant-owned записей; межтенантный доступ запрещён;
- у каждой бизнес-сущности ровно один модуль-владелец (`06-SOURCE-OF-TRUTH`);
- `Customer` — роль CRM `Contact`/`Company`, а не отдельная сущность;
- деньги хранятся как `BIGINT` в минимальных единицах плюс ISO 4217 `currency_code`;
- остаток изменяется только проводкой регистра, резерв ведётся отдельным регистром;
- финансовая запись неизменяема, исправление выполняется компенсирующей проводкой;
- domain events доставляются at-least-once, потребители идемпотентны;
- Local Node и клиентские приложения не являются источником истины;
- Windows и Linux поддерживаются равноправно, различаются только OS-адаптеры;
- базовый API — REST v1 + OpenAPI 3.1; Job/Event Infrastructure — transactional outbox + BullMQ;
- основной визуальный язык — Light/Warm Beige + natural Green, Gold accent и Graphite text; компоненты используют semantic tokens.

Машиночитаемый свод решений — `architecture-decisions.yaml`.

---

# ЧАСТЬ B — ОБЪЁМ ПЕРВОЙ ПОСТАВКИ (PILOT 1)

## 1. Назначение части B

Часть B определяет обязательный объём ближайшей поставки. Требование, отсутствующее здесь и в `REQUIREMENTS-COVERAGE.md`, в Pilot 1 не реализуется — независимо от того, насколько подробно оно описано в части A.

## 2. Продуктовый фокус Pilot 1

**Первая вертикаль:** малый товарный бизнес и небольшие интернет-магазины с 10–50 сотрудниками, одним юридическим лицом, 1–3 складами и до 100 одновременных пользователей.

### Проверяемая гипотеза

Компания готова использовать одну систему вместо раздельных CRM, учёта заказов и складской таблицы, если система обеспечивает единый путь:

`клиент → сделка → заказ → оплата → резерв → отгрузка → финансовая запись`.

### Не является целью Pilot 1

- замена бухгалтерского или налогового ПО;
- универсальная автоматизация любой отрасли;
- публичный CMS/Page Builder;
- POS и фискальные устройства;
- native mobile/desktop и offline-first;
- marketplace, OCR/AI, налоговый движок и Local Node.

## 3. Пользователи

| Роль | Основная задача | Ограничения |
|---|---|---|
| Owner/Admin | Настроить организацию, пользователей, роли и справочники | Видит все данные tenant |
| Sales Manager | Вести контакты и сделки, создавать заказы | Не управляет ролями и системными настройками |
| Warehouse Manager | Принимать, резервировать и отгружать товар | Не изменяет оплаты и финансовые счета |
| Finance Manager | Регистрировать и сверять оплаты, видеть базовый Cash Flow | Не изменяет складские движения |
| Auditor/Read-only | Просматривать операции и audit trail | Нет операций записи |

## 4. Обязательные бизнес-процессы

### BF-01 — Сделка до заказа

1. Менеджер создаёт или находит Contact/Company.
2. Создаёт Deal и переводит его по стадиям воронки.
3. Добавляет задачу или заметку.
4. При статусе Won создаёт Order с позициями и зафиксированными ценами.
5. Система сохраняет связь `Contact/Company → Deal → Order`.

### BF-02 — Заказ до завершения

1. Заказ в Draft не влияет на остаток.
2. Подтверждение заказа создаёт резерв при достаточном доступном остатке.
3. При недостаточном остатке подтверждение отклоняется с перечнем дефицита.
4. Регистрация успешной оплаты создаёт неизменяемую финансовую запись.
5. Отгрузка списывает резерв через Stock Ledger.
6. Отмена до отгрузки снимает резерв; после отгрузки выполняется отдельная операция возврата.
7. Завершённый заказ доступен в истории клиента, склада и финансов.

## 5. Функциональный объём Pilot 1

### Включено

- Core: tenant, users, sessions, RBAC, audit, files, events, notifications.
- CRM Lite: Contacts, Companies, Deals, Pipeline, Tasks, notes.
- Catalog: Products, Variants, Categories, базовая цена.
- Orders: Draft/Confirmed/Paid/Fulfillment/Completed/Cancelled.
- Inventory Lite: Warehouses, balances, Stock Ledger, receipts, reservations, shipments, returns.
- Finance Lite: payments, accounts, immutable transaction ledger, базовый Cash Flow.
- REST API и OpenAPI 3.1 для всех операций Pilot 1.
- Admin web application на русском языке; английская локализация архитектурно поддерживается, но не блокирует пилот.
- CSV-импорт Contacts и Products с preview, валидацией и отчётом об ошибках.

### Отложено за пределы Pilot 1

CMS, Page Builder, Procurement automation, Analytics Builder, Automation Engine, POS, Production, Delivery, Marketing, Communications, Marketplace, desktop- и mobile-клиенты, Document Intelligence/OCR, Banking, Tax, Access Control и Attendance, Collaboration Suite, Local Node.

Все перечисленное имеет статус `Target Architecture: Required` + `Pilot 1: Deferred` и описано в части A. Отсутствие в Pilot 1 не означает отсутствия в продукте.

## 6. Ключевые бизнес-правила

- `tenant_id` обязателен для tenant-owned записей; межтенантный доступ запрещён.
- В Commerce термин `Customer` является ролью CRM `Contact` или `Company`, а не отдельной дублирующей сущностью.
- Деньги хранятся в минимальных единицах валюты как `BIGINT` плюс ISO 4217 `currency_code`.
- Цена и описание позиции фиксируются в OrderItem и не меняются при последующем изменении Product.
- Остаток изменяется только проводкой Stock Ledger; прямое изменение balance запрещено.
- Финансовая запись не редактируется: исправление выполняется компенсирующей транзакцией.
- Domain events доставляются at-least-once; consumers обязаны быть идемпотентными.
- Все команды записи поддерживают idempotency key там, где повтор может создать деньги, заказ или движение товара.

## 7. Критерии приёмки Pilot 1

| ID | Критерий |
|---|---|
| AC-001 | BF-01 и BF-02 проходят E2E для трёх изолированных tenants |
| AC-002 | Попытки чтения/изменения чужого tenant дают отказ и фиксируются в security log |
| AC-003 | Повтор команды с тем же idempotency key не создаёт дубль заказа, оплаты или движения |
| AC-004 | Сумма Stock Ledger воспроизводит текущий остаток по SKU/складу |
| AC-005 | Сумма Finance Ledger воспроизводит Cash Flow за выбранный период |
| AC-006 | Все операции Pilot 1 доступны через документированный REST API |
| AC-007 | Критические E2E, integration и tenant-isolation тесты проходят в CI |
| AC-008 | Нагрузочный профиль Pilot 1 из NFR выдержан на эталонном окружении |
| AC-009 | Восстановление тестового backup успешно проведено и задокументировано |
| AC-010 | Не менее трёх пилотных компаний завершили BF-01/BF-02 без помощи разработчика |

## 8. Продуктовые метрики пилота

- Time to first completed order: не более одного рабочего дня после настройки.
- Доля заказов, проведённых end-to-end без ручного исправления данных: ≥ 95%.
- Не менее 3 из 5 пилотных компаний используют систему еженедельно к концу восьмой недели пилота.
- Не менее 80% активных менеджеров создают или обновляют CRM/Order записи еженедельно.
- Ноль подтверждённых случаев межтенантной утечки данных.

## 9. Архитектурный baseline

Относится ко всей платформе, а не только к Pilot 1. Источник — `architecture-decisions.yaml`.

- Backend: Node.js LTS + TypeScript, modular monolith.
- Database: PostgreSQL 16, shared schema, `tenant_id`, RLS.
- Job/Event Infrastructure: transactional outbox + Redis и BullMQ, retry, DLQ, идемпотентные потребители. Отдельного брокера сообщений в baseline нет.
- Frontend: React + TypeScript.
- API: REST v1 + OpenAPI 3.1. GraphQL — возможный будущий BFF-слой, в baseline не входит.
- Storage: S3-совместимое хранилище.
- Операционные системы сервера: Windows и Linux, равноправно.

## 10. Управление изменениями

Новое требование входит в **Pilot 1** только если:

1. связано с BF-01 или BF-02;
2. имеет идентификатор `REQ-*`;
3. содержит acceptance criteria;
4. отражено в `REQUIREMENTS-COVERAGE.md`;
5. получило решение Product Owner о включении и влиянии на срок.

Требование целевой платформы, не входящее в Pilot 1, добавляется в часть A вместе с документом подсистемы и статусом `Pilot 1: Deferred`. Такое добавление не расширяет объём первой поставки и не требует пересчёта сроков пилота.

Отсутствие подсистемы в части B не даёт основания считать её необязательной: это ошибка чтения, которую и устраняет разделение на две части.
