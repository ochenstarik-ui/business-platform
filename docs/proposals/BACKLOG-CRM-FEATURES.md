# Backlog: зрелые CRM-механики (разбор SugarCRM / Vtiger)

<!-- normative:start -->
> **Reference** · **Pilot 1: Not applicable**  
> Каталог идей к рассмотрению. Не создаёт обязательств и **не расширяет Target Architecture**, пока по каждому пункту не принят отдельный документ подсистемы + запись в реестре решений (см. governance-freeze ниже).
<!-- normative:end -->

Источник: разбор SugarCRM CE / SuiteCRM и Vtiger (2026-09-02). Цель — не копировать эти продукты, а зафиксировать проверенные временем бизнес-механики как кандидатов для «Кроны». Прямое копирование кода SugarCRM/Vtiger не предполагается; Vtiger Public License и лицензии Sugar требуют отдельной юридической проверки — берём требования и UX, реализация собственная.

## Governance-freeze (важно)

Аудит репозитория 2026-09-02 (`../REVIEW-FINDINGS-2026-08-31.md` и связанные) рекомендует **приостановить расширение Target Architecture новыми модулями**: спецификация уже значительно опережает реализацию. Поэтому этот документ — **backlog**, а не набор нормативных доков. Ни один пункт не входит в Target Architecture и в Pilot 1, пока владелец продукта не примет решение и не будет создан отдельный документ подсистемы (`docs/NN-*.md`) + запись в `../../architecture-decisions.yaml` + классификация в `DOCUMENT-MAP`.

Приоритет здесь — предполагаемый (из источника), а не утверждённый.

## Продвинуто в Target Architecture (ADR-017, 2026-09-02)

Решением владельца следующие пункты включены в целевую архитектуру (статус `Pilot 1: Deferred`) и больше не являются backlog: Approval Engine (`103`), Customer 360/Entity Timeline (`104`), Unified Inbox (`105`), Help Desk/SLA/Customer Portal (`106`), Entity/Module Builder + AI Module Builder (`107`), Sales Playbooks/Deal Workspace/AI Sales Analyst/Conversation Intelligence (`108`), Process Designer (`13-AUTOMATION-ENGINE` §11). Остаются в backlog (ждут отдельных решений): **CPQ/Price Books, Forecasts/Quotas, Work Orders/Service Management, Consent Center, Booking/Appointments, eSign**.

## Уже покрыто архитектурой «Кроны»

Custom Fields, Layout/Form editor, JSONB-модель расширяемых данных, AI Gateway/Agent Framework, Business Analyst/Marketer, Project Context, BYOAI — повторять не нужно. Расширение сверх этого — не только менять поля существующих сущностей, но **создавать новые сущности/модули** (см. Entity/Module Builder ниже).

## Кандидаты

| Функция | Источник | Предл. приоритет | Суть | Пересечение с существующим |
|---|---|---|---|---|
| Entity / Module Builder | Sugar Studio (расширенно) | P1 | Пользователь создаёт новую сущность (поля, связи, формы, списки, RBAC, audit, события, AI-контекст) — не только кастомные поля | `11-ENTITY-ENGINE`, `51-CONFIGURATION-ENGINE`, `34-MODULE-SYSTEM` |
| AI Module Builder | — (сильнее Sugar/Vtiger) | P1 | По текстовому описанию AI генерирует draft сущности/связей; человек подтверждает создание | `101-AI-AGENT-FRAMEWORK`, Entity Builder |
| Process Designer / Automation Engine | Vtiger Process Designer | P0/P1 | Визуальный конструктор: триггеры, условия, ветвления, задержки, действия (в т.ч. Invoke AI Agent, Approval) | `13-AUTOMATION-ENGINE`, `12-EVENT-ENGINE` |
| Approval Engine | Vtiger Approvals | P0/P1 | Общий платформенный слой согласований (скидки, закупки, публикации). AI может инициировать, но не обходить | `10-PERMISSIONS`, `101-AI-AGENT-FRAMEWORK` (Guardian) |
| Customer 360 / Entity Timeline | Vtiger One View | P0 | Единая лента событий по клиенту (сделки, заказы, оплаты, коммуникации, тикеты, AI-insights) поверх универсального Timeline | `22-CRM`, `33-ANALYTICS`, `12-EVENT-ENGINE` |
| Unified Inbox | Vtiger Mailroom | P0/P1 | Единая шина сообщений (Email/Telegram/MAX/WhatsApp/VK/Chat/Phone); AI-классификация в Lead/Deal/Ticket/Task | `32-COMMUNICATIONS`, `102-AI-BUSINESS-TEAM` (Connector API) |
| Sales Playbooks + AI Sales Coach | Vtiger Playbooks | P1 | Обязательные действия по стадиям сделки; AI подсказывает пропущенные этапы и следующий шаг | `22-CRM` |
| Deal Workspace / Deal Room | Vtiger Deal Room | P1 | Рабочее пространство сделки: health, прогресс по стадиям, playbook, AI next action, timeline | `22-CRM` |
| AI Deal Intelligence / Sales Analyst | Vtiger Calculus AI | P1 | Скоринг (health, fit, authority, close probability, churn) + next best action как специализированный агент | `101`, `102` |
| Conversation Intelligence | Vtiger | P1 | Из переписок/звонков извлекать sentiment, intent, бюджет, конкурентов, ЛПР, обещания, next action | `101`, `102` |
| Help Desk / SLA | Vtiger Help Desk | P1 | Тикеты, очереди, SLA (first response/resolution/escalation), CSAT, knowledge base; AI-прогноз нарушения SLA | новый bounded context `support` |
| Customer Portal | Vtiger Customer Portal | P1 | Личный кабинет клиента (заказы, счета, документы, тикеты, чат); white-label/домен | `08-MULTITENANCY`, `19-CMS` |
| CPQ / Price Books | Vtiger CPQ | P2 | Прайс-буки, правила цен/скидок, бандлы, версии quote, шаблоны КП, правила согласования | `21-COMMERCE` |
| Forecasts / Quotas / Targets | Vtiger | P2 | Sales Performance Layer: план/факт/pipeline/вероятность | `33-ANALYTICS` |
| Work Orders / Service Management | Vtiger Work Orders | P2 | Assets, service contracts, work orders, техники, визиты, гарантии — field service вертикали | новый bounded context `service` |
| Consent / Privacy Center | Vtiger Privacy Guard | P2 | Согласия (тип, источник, версия, granted/revoked, proof) | `09-SECURITY-ARCHITECTURE` |
| Booking / Appointments | Vtiger Scheduling | P2/P3 | Слоты, рабочие часы, автоназначение, напоминания, перенос | `69-BUSINESS-CALENDAR` |
| eSign Connector | — | P3 | Провайдеро-независимый слой подписания документов | `15-INTEGRATION-ARCHITECTURE` |

## Сквозные архитектурные правила (согласуются с текущей архитектурой)

1. **Общие платформенные слои, а не копии в каждом модуле.** Один Automation Engine, один Approval Engine, один Unified Inbox, один Entity Timeline — модули подключаются к ним. Согласуется с modular monolith и `12-EVENT-ENGINE`/`13-AUTOMATION-ENGINE`.
2. **AI не обходит бизнес-логику.** Любое действие агента: `AI → Tool Request → Policy/RBAC → Guardian → Approval (если нужно) → Domain Command → Audit`. AI не пишет в БД напрямую. Уже заложено в `101-AI-AGENT-FRAMEWORK` §7–§11 — Approval Engine это усиливает.
3. **Единую AI-платформу не дробить.** В отличие от Vtiger (Prompt Builder / Agent Builder / Calculus как отдельные системы), у «Кроны» один путь: AI Gateway → Orchestrator → специализированные агенты. Брать use-cases, не архитектуру.

## Связь с продуктовым решением

Многие пункты (Sales AI, Customer 360, Conversation Intelligence, Unified Inbox) относятся к AI-дифференциатору «Кроны». Это пересекается с открытым вопросом «ERP-first или AI-first первый пилот» (`../REVIEW-FINDINGS-2026-08-31.md`, §PA-11 нет — см. аудит §17/§25). Приоритизация backlog зависит от этого решения владельца.

## Рекомендуемый порядок оформления (после снятия freeze)

Если/когда владелец решит развивать это направление, оформлять по одному документу подсистемы на пункт (аудит предлагает файлы `AUTOMATION-ENGINE`, `APPROVAL-ENGINE`, `CUSTOM-ENTITY-MODEL`, `CUSTOMER-360`, `UNIFIED-COMMUNICATIONS`, `SUPPORT-SLA`, `CUSTOMER-PORTAL`, `AI-SALES-INTELLIGENCE`, `CONVERSATION-INTELLIGENCE`, `AI-MODULE-BUILDER`), с включением в реестр решений, Roadmap, Module Registry и OpenAPI-роадмап. Начинать с P0 и только после консолидации baseline и закрытия PA-01…PA-10.
