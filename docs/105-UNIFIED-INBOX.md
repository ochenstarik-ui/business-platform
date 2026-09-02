# Unified Inbox (омниканальная шина сообщений)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

Unified Inbox — **единая коммуникационная шина**: все входящие и исходящие сообщения по всем каналам проходят через один слой и связываются с любыми сущностями. Идея зрелая (Vtiger Mailroom/Conversations); реализация — «Кроны». Введён `adr/ADR-017-crm-platform-layers.md`. Расширяет `32-COMMUNICATIONS` и использует Connector API (`102-AI-BUSINESS-TEAM`, `15-INTEGRATION-ARCHITECTURE`).

## 1. Каналы и модель

```text
Email · Telegram · MAX · WhatsApp · VK · Website Chat · Phone → Unified Inbox
```

```text
Message      нормализованное сообщение (канал, направление, автор, контент, вложения)
Thread       переписка, привязанная к сущности
Channel      подключённый канал (через Connector API)
Assignment   ответственный/очередь
```

Сообщение платформенно связывается с любой сущностью: Contact, Company, Lead, Deal, Order, Ticket, Invoice, Project, кастомная сущность.

## 2. AI-классификация и маршрутизация

Входящее сообщение классифицируется агентом и превращается в бизнес-объект:

```text
Класс:  продажа · поддержка · жалоба · спам · вопрос · счёт · заявка · отзыв · партнёрство
Объект: Lead · Deal · Ticket · Task · Complaint · Review
```

Классификация — вывод AI (подчиняется evidence/permissions); создание объектов проходит обычную доменную команду и permissions (`101-AI-AGENT-FRAMEWORK`), а не пишется в БД напрямую.

## 3. Инварианты

- Один канал подключается через Connector API; смена API канала не меняет модель Inbox.
- Каждое сообщение попадает в Entity Timeline (`104-CUSTOMER-360`) связанной сущности.
- Исходящие сообщения, требующие санкции (рассылка, публикация), проходят Approval Engine (`103-APPROVAL-ENGINE`).
- Обработка входящих идемпотентна: повторная доставка вебхука канала не создаёт дубль (consumer-inbox подход, `12-EVENT-ENGINE`).

## 4. Ключевые решения

1. Unified Inbox — платформенный слой; сообщения связываются с любыми сущностями.
2. Каналы подключаются через Connector API; логика не зависит от конкретного API.
3. AI-классификация создаёт бизнес-объекты только через доменные команды и permissions.
4. Сообщения попадают в Entity Timeline; обработка идемпотентна.

Связанные документы: `ADR-017`, `32-COMMUNICATIONS.md`, `104-CUSTOMER-360.md`, `103-APPROVAL-ENGINE.md`, `15-INTEGRATION-ARCHITECTURE.md`, `102-AI-BUSINESS-TEAM.md`.
