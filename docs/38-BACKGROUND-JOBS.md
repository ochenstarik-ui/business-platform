# Подсистема Background Jobs

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Подсистема фоновых задач (Background Jobs) предназначена для асинхронного выполнения длительных, ресурсоемких или отложенных операций.

## 1. Выбор технологии очереди (Job Queue)
- **Primary Job Queue**: **BullMQ** (на базе Redis).
  - *Justification*: Зрелое, стабильное решение, нативная поддержка TypeScript, отличная экосистема и мониторинг. Redis уже используется в стеке для кэширования, что снижает накладные расходы на инфраструктуру.
  - *Alternative considered*: pg-boss (на базе PostgreSQL) рассматривался для упрощенных инсталляций on-premise без Redis, но выбор сделан в пользу BullMQ для гарантии высокой производительности.

## 2. Архитектура очередей (Queue Architecture)
Очереди логически разделены по приоритету и типу задач для предотвращения блокировки критических бизнес-процессов тяжелыми задачами.

### Именованные очереди:
- **critical**: Высший приоритет (проведение платежей, резервирование остатков на складе).
- **high**: Высокий приоритет (отправка уведомлений, webhooks, транзакционные email).
- **default**: Стандартный приоритет (импорт/экспорт данных, генерация отчетов, обработка медиа).
- **low**: Низкий приоритет (фоновое реиндексирование поиска, агрегация аналитики, очистка старых данных).

### Конфигурация:
- **Worker pools**: Изолированные пулы воркеров для каждой группы очередей.
- **Concurrency**: Настраиваемый уровень параллелизма (concurrency) индивидуально для каждой очереди.

## 3. Типы задач (Job Types) и их очереди
- **critical**: (резерв под срочные системные транзакции)
- **high**:
  - Email sending (Отправка писем)
  - SMS sending (Отправка SMS)
  - Push notification (Пуш-уведомления)
  - Telegram message (Отправка в ТГ)
  - Webhook delivery (Доставка вебхуков)
  - Scheduled automation trigger (Триггеры CRM автоматизаций)
- **default**:
  - File virus scan (Антивирусная проверка)
  - Image processing/resizing (Обработка изображений)
  - Import processing (Обработка импорта CSV/XML)
  - Export generation (Подготовка выгрузок)
  - Report PDF generation (Генерация отчетов)
- **low**:
  - Search index sync (Синхронизация с Elastic/OpenSearch)
  - Analytics aggregation (Сборка витрин данных)
  - Recurring job scheduling (Ежедневные проверки: просроченные инвойсы)
  - Tenant backup (Бэкапы SaaS-тенантов)
  - Cache warmup (Прогрев кэша)
  - Data cleanup/archiving (Очистка логов и архивация)

## 4. Определение задачи (Job Definition)
Каждая задача стандартизирована:
- **Job type**: Строковой идентификатор задачи (например, `send_email`).
- **payload**: Типизированные (TypeScript) данные, необходимые для выполнения.
- **attempts**: Максимальное количество попыток (retry count).
- **backoff**: Стратегия задержки между попытками (exponential delay).
- **delay**: Опциональная начальная задержка перед стартом (delay in ms).
- **priority**: Числовое значение приоритета внутри одной очереди (lower = higher priority).
- **tenant_id**: Обязательный параметр в payload для мультитенантной изоляции.

## 5. Стратегия повторов (Retry Strategy)
- По умолчанию: 3 попытки (attempts).
- Exponential backoff: пауза между попытками растет (1s, 5s, 30s).
- **Dead letter queue**: После исчерпания попыток задача переводится в статус `failed` (BullMQ failed set) для разбора инцидента.

## 6. Обработка ошибок (Failed Jobs)
- Упавшие задачи хранятся в Redis (или `failed_jobs` для долгосрочного хранения).
- В Admin UI доступен интерфейс: просмотр деталей ошибки (stack trace), ручной перезапуск (retry), удаление (discard).
- Настроены алерты при превышении порога падений (alert on failed job spike).

## 7. Задачи по расписанию (Scheduled Jobs / Cron)
Задачи, выполняемые периодически (BullMQ RepeatableJob):
- Определяются в коде через cron expression (например, `0 8 * * *`).
- Примеры: ежедневная утренняя проверка просроченных инвойсов (`check_overdue_invoices`), еженедельная генерация отчетов по понедельникам, ежечасная очистка истекших сессий авторизации.

## 8. Мониторинг (Monitoring)
- **Bull Board**: Встроенный Web UI дашборд для визуального мониторинга очередей.
- **Metrics**: Сбор метрик — глубина очередей (queue depth), скорость обработки (processing rate), процент ошибок (failure rate), среднее время выполнения (average job duration).
- **Alerting**: Интеграция с системами алертинга при условии: queue depth > threshold или failure rate > threshold.

## Схема обработки задач

```mermaid
stateDiagram-v2
    [*] --> Waiting : Добавление в очередь
    Waiting --> Active : Воркер берет задачу
    Waiting --> Delayed : Задана задержка (delay)
    Delayed --> Waiting : Время вышло
    
    Active --> Completed : Успешное выполнение
    Completed --> [*]
    
    Active --> Failed : Ошибка выполнения
    Failed --> Waiting : Retry (остались attempts)
    Failed --> DeadLetter : Исчерпаны attempts
```

## Архитектура очередей (Queue Architecture)

```mermaid
flowchart LR
    subgraph Producers
        API[API Server]
        Cron[Cron Scheduler]
        Triggers[System Triggers]
    end

    subgraph Redis BullMQ
        Q_Crit[(Critical Queue)]
        Q_High[(High Queue)]
        Q_Def[(Default Queue)]
        Q_Low[(Low Queue)]
    end

    subgraph Worker Nodes
        W_Crit[Critical Workers]
        W_High[High Workers]
        W_Def[Default Workers]
        W_Low[Low Workers]
    end

    API -->|Payments| Q_Crit
    API -->|Emails| Q_High
    API -->|Reports| Q_Def
    Cron -->|Cleanup| Q_Low
    Triggers -->|Webhooks| Q_High

    Q_Crit --> W_Crit
    Q_High --> W_High
    Q_Def --> W_Def
    Q_Low --> W_Low
```
