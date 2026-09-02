# Sales Intelligence: Playbooks, Deal Workspace, AI Sales Analyst, Conversation Intelligence

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Sales Intelligence — усиление CRM (`22-CRM`) зрелыми продажными механиками и AI. Зрелые идеи (Vtiger Playbooks / Deal Room / Calculus AI); реализация — на Agent Framework «Кроны» (`101-AI-AGENT-FRAMEWORK`, `102-AI-BUSINESS-TEAM`). Введён `adr/ADR-017-crm-platform-layers.md`.

## 1. Sales Playbooks

Для каждой стадии сделки — обязательный набор действий:

```text
Новый лид     → проверить компанию · определить ЛПР · первый контакт
Квалификация  → бюджет · потребность · срок · ЛПР
Предложение   → КП · согласование скидки · отправка
Переговоры    → follow-up · согласование условий
```

Playbook — конфигурация стадий (`51-CONFIGURATION-ENGINE`), не хардкод.

## 2. Deal Workspace

Рабочее пространство сделки вместо плоской карточки: health-скор, прогресс по стадиям, чек-лист playbook, AI next action, timeline (`104-CUSTOMER-360`).

```text
Deal Health 82% · AI Risk LOW
Lead ✓ → Qualify ✓ → Demo ● → Proposal ○ → Contract ○
Playbook: ✓ первый звонок · ✓ demo · □ подготовить КП · □ согласовать скидку
AI Next Action: позвонить CFO завтра 10:30
```

## 3. AI Sales Analyst

Специализированный агент оценивает сделку и предлагает следующий шаг:

```text
Deal Health · Engagement · Fit · Authority · Sentiment · Close Probability · Churn Risk   (0–100)
Next Best Action: написать завтра 10:00–11:00 · упомянуть доставку · не давать доп. скидку
```

Скор и вероятности — **выводы/прогнозы**, а не факты (`101-AI-AGENT-FRAMEWORK` §11). AI Sales Coach предупреждает о пропущенных этапах:

```text
⚠ Сделка переведена в «Предложение», но бюджет не подтверждён и нет контакта с ЛПР · confidence 91%
```

## 4. Conversation Intelligence

Из переписок и звонков (Email, Calls, Chats, Telegram, WhatsApp, MAX, Meetings — через `105-UNIFIED-INBOX`) извлекаются: sentiment, intent, возражения, конкуренты, бюджет, срок, ЛПР, обещания, next action, риски.

```text
После звонка → Competitor=Bitrix24 · Budget=350000 · DecisionMaker=Director · Task=Call 15 Sep
```

Извлечённые объекты создаются доменными командами (permissions/audit), а не прямой записью; источник (запись/расшифровка) фиксируется как evidence.

## 5. Единая AI-платформа, не набор AI-функций

В отличие от дробления AI у зрелых CRM (отдельные Prompt/Agent/Predictive/Calculus), у «Кроны» один путь: AI Gateway → Business Orchestrator → специализированные агенты (`100-AI-GATEWAY`, `101`). Sales Analyst — ещё один агент, а не обособленная система.

## 6. Ключевые решения

1. Playbooks и Deal Workspace — конфигурация поверх CRM, не хардкод.
2. AI Sales Analyst и Conversation Intelligence — агенты на общем Agent Framework, а не отдельные AI-системы.
3. Все AI-оценки — выводы/прогнозы с обоснованием; извлечённые объекты создаются доменными командами.

Связанные документы: `ADR-017`, `22-CRM.md`, `101-AI-AGENT-FRAMEWORK.md`, `102-AI-BUSINESS-TEAM.md`, `104-CUSTOMER-360.md`, `105-UNIFIED-INBOX.md`, `51-CONFIGURATION-ENGINE.md`.
