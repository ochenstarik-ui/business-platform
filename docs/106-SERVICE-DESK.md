# Service Desk: Help Desk, SLA и Customer Portal

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Service Desk — новый bounded context поддержки клиентов: тикеты, SLA, база знаний, удовлетворённость и клиентский портал. Зрелые механики (Vtiger Help Desk / SLA / Customer Portal); реализация — «Кроны». Введён `adr/ADR-017-crm-platform-layers.md`.

## 1. Help Desk

```text
Ticket · Case · Queue · SupportTeam · KnowledgeBase · FAQ · CannedResponse · CustomerSatisfaction
```

Каналы обращений — через Unified Inbox (`105-UNIFIED-INBOX`): Email, Telegram, WhatsApp, MAX, VK, Website Chat, Phone, Customer Portal. Тикет связывается с клиентом и попадает в Entity Timeline (`104-CUSTOMER-360`).

## 2. SLA Engine

```text
SLAPolicy
├── First Response Time
├── Resolution Time
├── Business Hours
├── Priority
├── Escalation Level 1 / 2
└── Breach Action
```

SLA-таймеры считаются в рабочих часах; при риске нарушения — эскалация. AI (`101-AI-AGENT-FRAMEWORK`) может **прогнозировать** нарушение:

```text
⚠ SLA Risk 87% · причина: очередь + сложность обращения
```

Прогноз — вывод, не факт; эскалация исполняется доменной командой, а не напрямую агентом.

## 3. Customer Portal

Личный кабинет клиента: заказы, счета, оплаты, документы, договоры, сделки, обращения, поддержка, чат, проекты, файлы, история обслуживания.

- Изоляция и доступ — на общей multitenancy/permissions (`08-MULTITENANCY`, `10-PERMISSIONS`); портал не обходит RBAC.
- White-label и собственный домен — на общем слое (`08-MULTITENANCY`), а не отдельной реализацией.
- Загрузка файлов — через `16-FILES-MEDIA`.

## 4. Инварианты

- Тикет и SLA-события публикуются через Event Engine и попадают в Timeline клиента.
- Действия портала подчиняются RBAC клиента; клиент видит только свои данные (tenant/customer scope).
- CSAT-опрос создаётся событием закрытия тикета.

## 5. Ключевые решения

1. Service Desk — отдельный bounded context, использующий общие слои (Inbox, Timeline, Approval, Files).
2. SLA считается в рабочих часах с эскалацией; AI прогнозирует нарушение, но исполняет доменная команда.
3. Customer Portal не обходит RBAC/multitenancy; white-label — на общем слое.

Связанные документы: `ADR-017`, `105-UNIFIED-INBOX.md`, `104-CUSTOMER-360.md`, `103-APPROVAL-ENGINE.md`, `08-MULTITENANCY.md`, `10-PERMISSIONS.md`, `16-FILES-MEDIA.md`.
