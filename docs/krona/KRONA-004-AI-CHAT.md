# KRONA-004 — AI Chat, AI Roles & Business Team UX

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Авторская спецификация разработки (KRONA-серия). Реализационный ориентир, не нормативный контракт: при конфликте с нормативными `docs/*` и ADR приоритет у них (объём и технические решения). Индекс и сверка — `README.md`.
<!-- normative:end -->

**Проект:** Бизнес-экосистема «Крона»  
**Дата:** 2026-09-04  
**Статус:** архитектурное ТЗ  
**Приоритет:** высокий  
**Связано:** KRONA-002, KRONA-003, AI Gateway, AI Agent Framework, AI Business Team

---

## 1. Цель

Создать в «Кроне» единый встроенный AI-центр, который работает не как внешний чат, а как полноценная AI-команда бизнеса.

Пользователь должен иметь возможность:
- общаться с AI обычным языком;
- выбирать профессиональную роль;
- обращаться к AI из любого модуля;
- задавать вопросы по текущей странице;
- анализировать реальные данные бизнеса;
- создавать через AI черновики действий;
- передавать сложные задачи нескольким AI-специалистам;
- видеть историю, использование и стоимость;
- создавать собственные AI-роли.

> AI в Кроне понимает бизнес, текущий экран, пользователя, его права и доступные инструменты.

---

## 2. Два режима

```text
AI MODULE
= полноценный центр работы с AI-командой

CONTEXTUAL AI
= AI-помощник прямо на текущем экране
```

Оба используют одно ядро:

```text
AI Gateway
AI Orchestrator
Conversation Service
Memory
Tool Registry
Permissions
Guardian
Usage Ledger
```

---

## 3. Навигация

В основном sidebar:

```text
...
AI
Настройки
```

Внутри AI верхняя навигация:

```text
Чат | Команда | Задачи | История | Использование
```

Sidebar не раскрывается — соблюдается общая модель KRONA-003.

---

## 4. Главный экран AI

```text
AI-КОМАНДА

[ Общий чат ] [ Руководитель ] [ Аналитик ] [ Маркетолог ]
[ Финансист ] [ CRM ] [ Склад ] [ Контент ]

────────────────────────────────────────────────

Аналитик Кроны

Что хотите проанализировать?

[________________________________________]
```

---

## 5. Системные роли

Первый набор:

```text
Оркестратор
Руководитель
Бизнес-аналитик
Маркетолог
Финансовый аналитик
CRM-специалист
Специалист по продажам
Специалист по складу
Контент-специалист
```

---

## 6. Оркестратор

Оркестратор решает:

```text
ответить самостоятельно
или
передать специалисту
или
разбить задачу между агентами
```

Пример:

```text
Нужно увеличить прибыль ресторана на 10%.

Оркестратор
├── Аналитик → продажи / маржинальность
├── Маркетолог → привлечение / удержание
├── Финансист → расходы / прибыль
└── Склад → потери / списания / закупки
```

После выполнения пользователь получает единый итог.

---

## 7. AI-Руководитель

Работает с агрегированными данными:

```text
Sales
Finance
Inventory
CRM
Tasks
Marketing
Delivery
Operations
Business Analytics
```

Пример:

```text
Что сейчас самое проблемное в бизнесе?
```

Результат должен содержать:
1. вывод;
2. доказательства;
3. приоритет;
4. причины;
5. рекомендуемые действия;
6. доступные action-кнопки.

---

## 8. Бизнес-аналитик

Пример tools:

```text
sales.analytics.read
orders.analytics.read
inventory.analytics.read
finance.analytics.read
crm.analytics.read
marketing.analytics.read
```

Пример:

```text
Почему на Горском средний чек за неделю ниже Красного проспекта?
```

Аналитик сравнивает точки, периоды, категории, товары, скидки, каналы, время суток, клиентов, средний чек и маржинальность.

Выводы должны опираться на реальные данные.

---

## 9. AI-Маркетолог

Контекст:

```text
CRM segments
Sales history
Products
Promotions
Website
Social channels
Content calendar
Campaign analytics
Competitor research
```

Пример:

```text
Нужно увеличить продажи в понедельник и вторник.
```

AI может предложить:

```text
[Создать черновик акции]
[Создать сегмент]
[Подготовить контент]
[Поставить в календарь]
```

---

## 10. Финансовый аналитик

Работает с:

```text
payments
income
expenses
cash flow
accounts
profitability
cost structure
budget
```

AI не изменяет финансовые документы напрямую.

---

## 11. CRM-специалист

Работает с:

```text
customers
companies
suppliers
segments
activity
orders
communications
customer timeline
```

Примеры:

```text
Найди клиентов, которых стоит вернуть.
Какие клиенты перестали заказывать?
Создай сегмент VIP.
```

---

## 12. Специалист по складу

Работает с:

```text
products
ingredients
stock
warehouses
movements
write-offs
receipts
reservations
inventory
suppliers
```

Примеры:

```text
Что скоро закончится?
Где выросли списания?
Что нужно заказать на следующую неделю?
```

---

## 13. Контент-специалист

Работает с Brand Kit, Media Library, товарами, акциями, сайтом, VK, Telegram, MAX и Content Calendar.

Приоритет медиа:

```text
Real Media
↓
Existing Product Assets
↓
AI generation only when needed
```

---

## 14. Contextual AI

Глобальная кнопка:

```text
✦ Спросить Крону
```

AI автоматически получает разрешённый контекст текущего экрана:

```text
tenant
business unit
location
module
section
page
entity
selected entity ID
filters
selected period
selected rows
user
permissions
locale
timezone
```

---

## 15. Примеры контекстного AI

```text
Склад → Остатки → Горский 1/1
Что здесь не так?
```

```text
CRM → Клиент
Что можно ему предложить?
```

```text
Заказ
Почему такая высокая себестоимость?
```

```text
Аналитика
Объясни этот провал.
```

---

## 16. Action Cards

AI-ответы — не только текст.

```text
┌──────────────────────────────┐
│ Найдено 342 клиента          │
│ без заказа > 45 дней         │
│                              │
│ [Открыть сегмент]            │
│ [Создать кампанию]           │
└──────────────────────────────┘
```

---

## 17. Уровни действий

```text
READ
SUGGEST
DRAFT
EXECUTE
```

`EXECUTE` требует повышенного контроля.

---

## 18. Безопасность

AI никогда не пишет напрямую в БД:

```text
AI
↓
Tool Request
↓
Policy Check
↓
RBAC
↓
Guardian
↓
Approval if required
↓
Domain Command
↓
Business Logic
↓
Database
↓
Audit
```

Изменение цен, удаление, массовые рассылки, публикации, рекламные расходы, финансовые операции, возвраты, права и конфигурация требуют соответствующей политики и подтверждения.

---

## 19. Роль — не просто prompt

```text
Agent
├── System Instructions
├── Business Context
├── Memory
├── Allowed Tools
├── Allowed Data
├── Skills
├── Output Rules
├── Approval Rules
├── Cost Policy
└── Model Routing Policy
```

---

## 20. Пользовательские агенты

```text
AI → Команда → Создать агента
```

Например:

```text
Управляющий рестораном

✓ Продажи
✓ Склад
✓ Заказы
✓ Доставка
✓ Аналитика
```

Custom agent не может получить больше прав, чем разрешают tenant policy и права пользователя.

---

## 21. AI Tasks

```text
AI → Задачи
```

Типы:

```text
одноразовые
длительные
многоагентные
запланированные
```

Статусы:

```text
QUEUED
PLANNING
RUNNING
WAITING_APPROVAL
COMPLETED
FAILED
CANCELLED
```

---

## 22. История и память

История хранит conversation, agent, user, tenant, context, tool calls, approvals, usage и cost.

Память разделяется:

```text
Conversation Memory
User Memory
Business Memory
Entity Context
```

---

## 23. Архитектура

```text
Frontend AI Chat
        ↓
AI Conversation Service
        ↓
AI Orchestrator
        ↓
Agent / Role
        ↓
Context Builder
        ↓
Tool Registry
        ↓
CRM / Sales / Stock / Finance / Marketing / Analytics / Website
        ↓
Policy / RBAC / Guardian
        ↓
AI Gateway
        ↓
Provider Router
        ↓
GigaChat / Yandex / OpenRouter / BYOAI / Local
```

---

## 24. Model Routing

```text
простая классификация → cheap model
обычный чат          → standard model
сложная аналитика    → stronger model
исследование         → premium model
изображение          → image provider
голос                → speech provider
видео                → video provider
```

Provider не зашивается в UI. Пользователь работает с **Krona AI**.

---

## 25. Стоимость и AI Wallet

Модель:

```text
Subscription
+
AI Wallet
```

Показываем стоимость в рублях, а не токенах.

```text
Сегодня       18,42 ₽
Этот месяц    486,30 ₽
Лимит         1 500 ₽
```

Базовые AI-возможности могут входить в тариф.

Ресурсоёмкие операции:

```text
глубокая аналитика
большие документы
массовый анализ
premium models
изображения
голос
видео
длительные AI tasks
```

оплачиваются из AI Wallet.

Предварительная коммерческая модель:

```text
actual provider cost
+
20% Krona markup
```

---

## 26. Budget Guard

Настройки:

```text
дневной лимит
месячный лимит
лимит пользователя
лимит агента
лимит операции
```

Пример:

```text
AI бюджет: 3 000 ₽ / месяц
Предупреждение: 80%
Hard stop: 100%
```

---

## 27. Data Sensitivity

Классификация:

```text
GREEN
YELLOW
RED
```

При необходимости перед внешним provider:

```text
detect PII
↓
redact / pseudonymize
↓
send
↓
restore references locally
```

AI permissions всегда:

```text
AI permissions ≤ User permissions
```

---

## 28. Multi-tenant и Audit

Контекст tenant-ов никогда не смешивается.

Обязательные идентификаторы:

```text
tenant_id
conversation_id
user_id
agent_id
```

Audit включает:

```text
user request
agent
tool call
data scope
approval
domain command
result
provider
model
cost
timestamp
```

---

## 29. Krona Color System для AI

```text
ai.primary  #B78335
ai.soft     #EFE3CD
ai.surface  #F6F0E4
ai.border   #DCC496
ai.text     #6F4C20
```

Принцип:

```text
Green = business action
Gold  = AI / brand intelligence
```

---

## 30. Restaurant Profile — AI

Первый Restaurant / Delivery профиль должен дать AI доступ через tools к:

```text
Orders
Customers
Products
Menu
Recipes
Ingredients
Inventory
Purchasing
Write-offs
Payments
Delivery
Couriers
Website
Promotions
Marketing
Analytics
```

Примеры:

```text
Почему вчера упала выручка?
Какие блюда дают наименьшую маржу?
Что нужно заказать завтра?
Какие клиенты давно не заказывали?
Почему выросло время доставки?
Подготовь акцию на слабый период.
Сделай контент под эту акцию.
```

---

## 31. AI + Marketing + Website

Ключевая цепочка:

```text
Sales Analytics
↓
Customer Segment
↓
Promotion
↓
Content
↓
Website
↓
VK / Telegram / MAX
↓
Campaign Analytics
```

AI может создавать черновики страниц, SEO, описания, баннеры и кампании. Публикация выполняется только через разрешённое действие.

---

## 32. AI + Configuration Engine

В будущем:

```text
Добавь в клиентов поле "Любимый ресторан".
```

AI формирует предложение:

```text
Entity: Customer
Field: favorite_restaurant
Type: entity-reference
```

Изменение Configuration Engine проходит через approval.

---

## 33. Backend Services

```text
AIConversationService
AIOrchestratorService
AgentRegistryService
ContextBuilderService
ToolRegistryService
AITaskService
AIMemoryService
AIUsageService
AIBudgetService
AIApprovalService
AIProviderRouter
```

---

## 34. Frontend Components

```text
AIChat
AIComposer
AgentSelector
AIContextBadge
AIToolResult
AIActionCard
AIApprovalCard
AITaskProgress
AIUsageWidget
AIHistory
AIContextPanel
AIQuickPrompts
AISuggestion
```

---

## 35. Предварительный API

```text
POST /ai/conversations
GET  /ai/conversations
GET  /ai/conversations/:id
POST /ai/conversations/:id/messages

GET  /ai/agents
GET  /ai/agents/:id

POST /ai/tasks
GET  /ai/tasks/:id

POST /ai/actions/:id/approve
POST /ai/actions/:id/reject

GET  /ai/usage
GET  /ai/budget
```

Финальный контракт фиксируется OpenAPI.

---

## 36. Streaming и отказоустойчивость

Ответы стримятся. UI может показывать статус работы:

```text
Анализирует продажи...
Проверяет склад...
Сравнивает периоды...
```

Без раскрытия внутренней chain-of-thought.

Provider fallback:

```text
Primary
↓ failure
Fallback
↓
continue conversation
```

---

## 37. Проактивные рекомендации

Пример:

```text
✦ Крона заметила:
списания лосося за 7 дней выросли на 31%.

[Посмотреть] [Спросить AI] [Скрыть]
```

Thresholds, частота и типы инсайтов настраиваются.

---

## 38. Definition of Done — MVP

```text
✓ AI есть в основном меню
✓ conversation history
✓ Agent Selector
✓ Оркестратор
✓ Руководитель
✓ Аналитик
✓ Маркетолог
✓ contextual AI
✓ page context
✓ tools ограничены permissions
✓ AI не пишет напрямую в DB
✓ рискованные actions требуют approval
✓ usage и cost считаются
✓ Budget Guard
✓ provider routing отделён от UI
✓ fallback
✓ streaming
✓ audit
✓ Restaurant profile имеет рабочие AI tools
```

---

## 39. Этапы

### Phase A — AI UX Foundation

```text
AI module shell
AI Chat
Agent Selector
Conversation History
Contextual AI panel
Streaming UI
```

### Phase B — AI Core

```text
Conversation Service
Agent Registry
Context Builder
Tool Registry
Provider Router
Usage Ledger
```

### Phase C — First Agents

```text
Orchestrator
Manager
Analyst
Marketer
```

### Phase D — Business Tools

```text
CRM
Sales
Inventory
Finance
Marketing
Website
```

### Phase E — Security

```text
Guardian
Approvals
RBAC
Audit
Budget Guard
PII policies
```

### Phase F — Restaurant Intelligence

```text
restaurant analytics
inventory insights
customer retention
delivery analysis
promotion generation
content workflow
```

### Phase G — Advanced Business Team

```text
multi-agent tasks
custom agents
scheduled AI tasks
proactive insights
business memory
```

---

## 40. Основной продуктовый принцип

Крона AI — не «чат-бот рядом с ERP».

> Крона AI — интеллектуальный слой над всей бизнес-платформой, который понимает текущий контекст, имеет строго контролируемый доступ к бизнес-инструментам, умеет привлекать специализированных агентов и превращать анализ в управляемые бизнес-действия.

---

## 41. Финальная схема

```text
                         USER
                           │
             ┌─────────────┴─────────────┐
             │                           │
        AI MODULE                 CONTEXTUAL AI
             │                           │
             └─────────────┬─────────────┘
                           │
                 Conversation Service
                           │
                     Orchestrator
                           │
       ┌──────────┬────────┼────────┬──────────┐
       │          │        │        │          │
    Manager    Analyst  Marketer Finance   Specialists
       │          │        │        │          │
       └──────────┴────────┼────────┴──────────┘
                           │
                    Context Builder
                           │
                      Tool Registry
                           │
        CRM / Sales / Inventory / Finance / Marketing
                           │
             Policy / RBAC / Guardian
                           │
                      AI Gateway
                           │
                    Provider Router
                           │
        GigaChat / Yandex / OpenRouter / BYOAI / Local
```
