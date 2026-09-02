# ADR-017: Зрелые CRM-механики как общие платформенные слои

## Status
Accepted, future horizon

## Date
2026-09-02

## Context
Разбор SugarCRM CE / SuiteCRM и Vtiger (`docs/proposals/BACKLOG-CRM-FEATURES.md`) выявил зрелые бизнес-механики, десятилетиями обкатанные в CRM: согласования, единый обзор клиента, омниканальные коммуникации, help desk/SLA, клиентский портал, конструктор сущностей, продажная аналитика. Ревью репозитория 2026-09-02 рекомендовало governance-freeze (документация опережает реализацию). Владелец продукта принял решение **включить** отобранный набор этих механик в целевую архитектуру — это легитимно снимает freeze для данного набора, не отменяя приоритет консолидации baseline и закрытия PA-01…PA-10 перед реализацией.

Ключевой риск при добавлении CRM-функций — «зоопарк» независимых надстроек, каждая со своим workflow, своими согласованиями и своей связью сообщений. Это противоречит modular monolith и общей событийной модели платформы.

## Options Considered
### Option 1: Реализовать каждую функцию внутри своего модуля
- **Pros:** быстрый локальный результат.
- **Cons:** дублирование workflow/approvals/inbox в CRM, Finance, Support, Orders; расхождение поведения; нарушение границ.

### Option 2: Не добавлять — оставить в backlog
- **Pros:** соблюдает freeze буквально.
- **Cons:** теряется решение владельца о продуктовом направлении; зрелые дифференциаторы откладываются бессрочно.

### Option 3: Добавить как общие платформенные слои
Approval, Automation/Process Designer, Unified Inbox, Entity Timeline — общие слои Core/Automation; модули к ним подключаются. Отраслевые функции (Service Desk, CPQ, Sales Intelligence) — отдельные bounded contexts на этих слоях.
- **Pros:** нет дублирования; согласуется с modular monolith и Event Engine; AI и модули используют единые механизмы.
- **Cons:** больше стартового проектирования общих слоёв.

## Decision
Выбран **Option 3**. Отобранный набор CRM-механик вводится в Target Architecture как **общие платформенные слои и bounded contexts**, все со статусом `Pilot 1: Deferred`:

- `100`+ платформенные слои: `103-APPROVAL-ENGINE`, `104-CUSTOMER-360` (Entity Timeline), `105-UNIFIED-INBOX`; Process Designer — визуальный слой существующего `13-AUTOMATION-ENGINE`.
- Отраслевые модули: `106-SERVICE-DESK` (Help Desk/SLA/Customer Portal), `107-ENTITY-MODULE-BUILDER` (+ AI Module Builder), `108-SALES-INTELLIGENCE` (Playbooks, Deal Workspace, AI Sales Analyst, Conversation Intelligence).

Сквозные правила:

1. **Общие слои, а не копии в модулях.** Один Automation Engine, один Approval Engine, один Unified Inbox, один Entity Timeline; модули подключаются к ним через Event Engine.
2. **AI не обходит бизнес-логику.** Любое действие агента: `AI → Tool Request → Policy/RBAC → Guardian → Approval (если требуется) → Domain Command → Audit`. AI не пишет в БД напрямую (усиливает `101-AI-AGENT-FRAMEWORK`).
3. **Единую AI-платформу не дробить.** Специализированные агенты идут через AI Gateway → Orchestrator, а не как обособленные AI-подсистемы.

Прямое копирование кода SugarCRM/Vtiger не выполняется; Vtiger Public License и лицензии Sugar требуют отдельной юридической проверки — берутся требования и UX, реализация собственная.

## Consequences
### Positive
- Зрелые механики доступны без дублирования логики; общий event-flow.
- AI-действия проходят единый контур policy/approval/audit.
- Отраслевые вертикали (авто, недвижимость, сервис) поддержаны через Entity/Module Builder.

### Negative
- Требуется спроектировать и реализовать общие слои раньше зависящих модулей.
- Расширяет объём Target Architecture (осознанно, решением владельца).

### Neutral
- Всё отложено за пределы Pilot 1; очередность — по `48-ROADMAP`. CPQ, Work Orders, Booking, eSign, Consent, Forecasts остаются в backlog (`docs/proposals/BACKLOG-CRM-FEATURES.md`) до отдельных решений.

## Review Triggers
- Смена продуктового направления (ERP-first ↔ AI-first), меняющая приоритет слоёв.
- Появление внешнего движка (BPM/approval), делающего собственный слой избыточным.

## Связанные документы
`103`–`108`, `13-AUTOMATION-ENGINE`, `12-EVENT-ENGINE`, `10-PERMISSIONS`, `34-MODULE-SYSTEM`, `101-AI-AGENT-FRAMEWORK`, `docs/proposals/BACKLOG-CRM-FEATURES.md`.
