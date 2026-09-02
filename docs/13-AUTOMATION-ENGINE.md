# Automation Engine (Движок автоматизации)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Обзор Automation Engine

**Automation Engine** — это мощный визуальный конструктор рабочих процессов (workflow builder), встроенный в ядро Business Platform. Он позволяет пользователям и администраторам автоматизировать рутинные бизнес-задачи без написания кода (No-Code).

Движок доступен сквозным образом для всех модулей платформы (CRM, Commerce, Inventory, Finance, CMS и др.), обеспечивая кросс-модульную интеграцию.

Архитектура автоматизации базируется на парадигме:
**Trigger (Триггер)** → **Conditions (Условия)** → **Actions (Действия)**.

---

## 2. Структура автоматизации

Каждое правило автоматизации представлено сущностью `AutomationRule`:

*   `id`: Уникальный идентификатор правила.
*   `tenant_id`: Идентификатор тенанта.
*   `name`: Понятное имя (например, "Новый лид из формы").
*   `description`: Описание логики работы.
*   `status`: Состояние (`active`, `inactive`, `draft`).
*   `trigger`: Объект `TriggerDefinition` (что запускает процесс).
*   `conditions`: Объект `ConditionGroup` (дополнительные фильтры и логика).
*   `actions`: Массив `ActionStep[]` (что нужно выполнить).
*   `version`: Версия правила.
*   `created_by`: ID автора.
*   `stats`: Статистика успешных и ошибочных выполнений.

### Диаграмма структуры: Trigger-Condition-Action

```mermaid
graph LR
    T["Trigger (Начало)"] --> C1{"Condition (Условие)"}
    C1 -->|True| A1["Action 1 (Например: Обновить статус)"]
    C1 -->|False| End["Завершение"]
    A1 --> A2["Action 2 (Например: Отправить Email)"]
    A2 --> End
```

---

## 3. Триггеры (Triggers)

Триггер — это точка входа в автоматизацию. Платформа поддерживает следующие типы:

1.  **Event triggers**: Реагируют на доменные события Event Engine (например, `entity.created`, `order.paid`, `stock.level_low`).
2.  **Schedule triggers**: Запуск по расписанию через Cron-выражения (например, "каждый понедельник в 9:00", "каждый день").
3.  **Webhook triggers**: Предоставляется уникальный URL; автоматизация запускается при получении внешнего HTTP-запроса (POST/GET).
4.  **Manual trigger**: Ручной запуск пользователем через интерфейс платформы (кнопка в карточке сущности или списке).
5.  **Form submission trigger**: Запуск при отправке определенной веб-формы или опроса (CMS/Marketing).
6.  **Document & Email triggers**: Реакция на документы (`document.recognized`) или email-вложения (`email_attachment.received`).
7.  **Banking & Financial triggers**: Реакция на транзакции (`bank.transaction.imported`, `bank.card.transaction.detected`).
8.  **Attendance triggers**: Реакция на события учета времени (`attendance.clock.in.late`, `attendance.terminal.offline`).

---

## 4. Система условий (Condition System)

Механизм условий определяет, должно ли выполняться правило и по какой ветке сценария пойдет процесс.

*   **ConditionGroup**: Логические группы (блоки AND/OR) для объединения условий. Поддерживается любая вложенность.
*   **Condition**: Конкретное правило проверки, состоящее из: `[Поле] [Оператор] [Значение]`.
*   **Операторы (Operators)**: `equals`, `not_equals`, `contains`, `starts_with`, `greater_than`, `less_than`, `is_empty`, `is_not_empty`, `in_list`, `matches_regex`.
*   **Даты и время**: Специальные макросы для дат: `is_today`, `is_this_week`, `is_overdue`, `days_ago(N)`.
*   **Связанные сущности (Related entity conditions)**: Поддержка Dot-нотации для проверки родительских или связанных записей. Например: `contact.company.industry == 'Tech'` (Проверить индустрию компании, к которой привязан контакт).

---

## 5. Каталог действий (Actions Catalog)

Движок поддерживает огромное количество преднастроенных действий для каждого модуля:

*   **CRM**: `create_contact`, `update_contact`, `create_deal`, `update_deal_stage`, `create_activity`, `create_task`.
*   **Commerce**: `update_order_status`, `create_order`, `apply_discount`.
*   **Inventory**: `create_stock_adjustment`, `create_purchase_request`.
*   **Notifications**: `send_email`, `send_sms`, `send_telegram`, `send_push`, `create_in_app_notification`.
*   **Communications**: `create_conversation`, `send_message`.
*   **Tasks**: `create_task`, `assign_task`, `complete_task`.
*   **Finance**: `create_transaction`, `create_invoice`.
*   **HTTP**: `http_request` (Отправка GET/POST/PUT/DELETE запросов во внешние системы с поддержкой кастомных хедеров).
*   **Platform (Общие)**: `update_field`, `add_tag`, `remove_tag`, `assign_owner`, `create_entity` (универсальное создание любой сущности).
*   **Control flow (Управление потоком)**: `wait` (пауза), `branch` (ветвление), `loop` (цикл по связанным записям).
*   **Script**: Выполнение изолированного JavaScript кода в sandbox-окружении (с жестко ограниченным API и тайм-аутом).

---

## 6. Выполнение действий (Action Execution)

Движок обеспечивает надежное и предсказуемое выполнение сценариев.

*   **Режимы выполнения**: По умолчанию действия выполняются последовательно (Sequential). Существует опция параллельного выполнения (Parallel) для независимых действий.
*   **Переменные (Variables)**: Результат выполнения одного шага можно сохранить в переменную и передать как входные данные на следующий шаг.
*   **Шаблонизация (Template Engine)**: Во всех текстовых полях действий поддерживается Mustache-подобный синтаксис. Пример: `Здравствуйте, {{contact.first_name}}! Ваш заказ на сумму {{order.total}} сформирован {{today}}.`
*   **Формулы**: Поддержка базовых математических формул и конкатенации строк при обновлении полей сущностей.

### Управление потоком (Control Flow)

*   **Branching (Ветвление - if/else)**: Шаг, распределяющий поток по разным сценариям. Каждая ветка имеет свой набор условий. Поддерживается Switch-подобная логика, резервная ветка `Else` и глубокая вложенность.
*   **Delays (Задержки)**: 
    *   Подождать заданное время (например, 2 часа, 3 дня).
    *   Подождать до определенной даты/времени (например, следующий рабочий день 9:00).
    *   Ожидание события (например, ждать статуса `order.paid` или прерваться по тайм-ауту).
*   **Approval steps (Шаги согласования)**:
    *   Приостановка автоматизации и отправка запроса на согласование пользователю или роли.
    *   Движок ждет решения (Approve / Reject).
    *   Срабатывание тайм-аута, если ответ не получен.
    *   Фиксация решения в аудите с подписью лица.

### Диаграмма выполнения (Execution Flow)

```mermaid
stateDiagram-v2
    [*] --> Triggered
    Triggered --> CheckConditions
    
    CheckConditions --> ExecuteActions: Условия выполнены
    CheckConditions --> [*]: Условия НЕ выполнены
    
    state ExecuteActions {
        [*] --> Step1
        Step1 --> WaitStep
        WaitStep --> Suspended
        Suspended --> Step2: Событие / Таймер
        Step2 --> CheckBranching
        CheckBranching --> BranchA: Условие А
        CheckBranching --> BranchB: Условие B
        BranchA --> Step3A
        BranchB --> Step3B
    }
    
    ExecuteActions --> Completed: Успешно
    ExecuteActions --> Failed: Ошибка
    Completed --> [*]
    Failed --> [*]
```

---

## 7. Надежность, Тестирование и Версионирование

### Retry логика (Повторы)
Для критичных шагов (особенно сетевых запросов — Webhooks, Emails) применяется логика повторов. Выполняется до 3-х попыток (Action-level retry) с экспоненциальной задержкой. Повторяющиеся сбои логируются с уведомлением владельцев тенанта.

### Тестирование (Testing)
*   **Test mode**: Возможность запустить черновик автоматизации (Draft) на моковых данных без реального применения Side-эффектов.
*   **Пошаговый отладчик (Debugger)**: Показывает значения переменных, входные/выходные payload на каждом этапе выполнения шага.
*   **Simulation**: Симуляция запуска на основе любого исторического события из Event Engine.

### Версионирование (Versioning)
Каждое сохранение правила генерирует новую версию (`v1`, `v2`...). Это позволяет:
*   Смотреть историю изменений (Кто и когда изменил логику).
*   Быстро откатываться к предыдущей рабочей версии.
*   Всегда точно знать, на какой версии отработало конкретное событие.

---

## 8. Логирование и мониторинг (Logging)

Платформа сохраняет полный след (Trace) выполнения каждой автоматизации:
*   Таблица `automation_run`: `id`, `automation_id`, `trigger_event_id`, `status` (running/completed/failed), `started_at`, `completed_at`.
*   Таблица `automation_run_step`: Лог каждого отдельного шага (`step_index`, `action_type`, `input` payload, `output` payload, `status`, `duration`).
*   Логи доступны как в отдельном UI администратора (Automation Logs), так и на таймлайне активности внутри самой сущности (Activity Timeline).

---

## 9. Шаблоны (Templates)

Для ускорения Onboarding-а клиентов в платформе реализована система шаблонов.
*   **Pre-built шаблоны**: Предустановленные сценарии по индустриям (Real Estate, E-commerce, IT Services).
*   **Marketplace**: Возможность устанавливать сложные Automation-пакеты из встроенного магазина.
*   **Export / Import**: Автоматизации можно экспортировать в виде JSON и переносить между тенантами или инстансами.

---

## 10. Примеры рабочих процессов (Examples)

### Пример 1: Маркетинг и маршрутизация лидов
**Сценарий:** `Form submission → create CRM lead → assign manager → send Telegram`
1. **Trigger:** `form.submitted` (Форма "Свяжитесь с нами").
2. **Action 1:** `create_entity` (Создать сущность "Лид" в CRM, замапить поля формы).
3. **Condition:** Если `lead.industry == 'Real Estate'`.
4. **Action 2:** `assign_owner` (Назначить менеджера "Иван Иванов").
5. **Action 3:** `send_telegram` (Отправить Ивану в Telegram уведомление: "Новый лид: {{lead.name}}").

### Пример 2: Управление запасами
**Сценарий:** `Stock level low → create purchase request → notify procurement manager`
1. **Trigger:** Event `stock.level_low` (Остаток на складе ниже порога).
2. **Action 1:** `create_purchase_request` (Создать заявку на закупку для товара `{{product.name}}`).
3. **Action 2:** `send_email` (Отправить email менеджеру по закупкам со списком дефицита).

### Пример 3: Оформление заказа
**Сценарий:** `Order paid → reserve stock → schedule delivery → send confirmation email`
1. **Trigger:** Event `order.paid` (Заказ перешел в статус "Оплачен").
2. **Action 1:** `create_stock_adjustment` (Списать/зарезервировать товары на складе).
3. **Action 2:** `http_request` (POST в логистическую систему для планирования доставки).
4. **Action 3:** `send_email` (Письмо клиенту: "Ваш заказ оплачен, ожидайте доставку").

### Пример 4: Onboarding после успешной сделки
**Сценарий:** `Deal won → create invoice → create onboarding tasks → notify team`
1. **Trigger:** Event `deal.won` (Сделка успешно закрыта).
2. **Action 1:** `create_invoice` (Сгенерировать счет на сумму сделки `{{deal.amount}}`).
3. **Action 2:** `create_task` (Задача "Провести Onboarding-встречу", исполнитель - Аккаунт-менеджер).
4. **Action 3:** `create_task` (Задача "Настроить доступ к платформе", исполнитель - Служба поддержки).
5. **Action 4:** `send_message` (Сообщение во внутренний чат: "Ура! Новая сделка: {{deal.name}} на {{deal.amount}}!").

### Пример 5: Распознавание входящих документов
**Сценарий:** `Email attachment received → Recognize doc → Create Purchase Request`
1. **Trigger:** Event `email_attachment.received` (Прикрепленный файл от поставщика).
2. **Action 1:** `recognize_document` (Отправить документ в Document Intelligence).
3. **Condition:** Если `document.type == 'Invoice'`.
4. **Action 2:** `create_purchase_request` (Сформировать заявку на закупку).

## 11. Process Designer и AI-узлы

Process Designer — визуальный конструктор поверх этого же движка (идея зрелая — Vtiger Process Designer; введено `adr/ADR-017-crm-platform-layers.md`). Он не создаёт отдельный workflow-движок: это UI над единым Automation Engine. Отдельных движков для CRM, Finance, Support, Marketing или Orders не заводится — все модули подключаются к одному.

Помимо базовых узлов (Trigger, Condition, Branch, Delay/Wait, Action, End) в каталог действий добавляются:

- **Request Approval** — приостановка процесса до решения Approval Engine (`103-APPROVAL-ENGINE`).
- **Invoke AI Agent** — вызов агента (`101-AI-AGENT-FRAMEWORK`) как шага процесса.
- **Invoke External Tool** — вызов инструмента из Tool Registry/MCP.
- Каналы Unified Inbox (`105-UNIFIED-INBOX`): Send Email/Telegram/MAX/WhatsApp.

Пример AI-процесса (workflow + AI + агенты + человеческое согласование):

```text
Новый лид → Business Analyst анализирует компанию → AI score
если score > 75 → Business Marketer готовит предложение → задача менеджеру
если нет ответа 24 ч → AI готовит follow-up → Approval → отправка
```

AI-узлы подчиняются общему контуру безопасности (`ADR-017`): `AI → Policy/RBAC → Guardian → Approval (если требуется) → Domain Command → Audit`. Агент не пишет в БД напрямую и не обходит Approval Engine.
