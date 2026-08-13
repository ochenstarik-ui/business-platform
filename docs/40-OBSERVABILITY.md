# Наблюдаемость (Observability)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Included**  
> Документ определяет обязательное поведение первой поставки.
<!-- normative:end -->

Данный документ определяет стандарты наблюдаемости (Observability) для Business Platform, построенные на "трех столпах": Логи (Logs), Метрики (Metrics) и Трассировки (Traces).

## 1. Архитектура стэка наблюдаемости

```mermaid
graph TD
    subgraph Business Platform Services
        API[Node.js API]
        Workers[Node.js Workers]
    end
    
    subgraph Observability Stack
        Pino[Pino JSON Logs] --> |Promtail / Vector| Loki[(Grafana Loki)]
        PromClient[prom-client Metrics] --> |Scrape| Prometheus[(Prometheus)]
        OTel[OpenTelemetry Traces] --> |OTLP| Tempo[(Grafana Tempo)]
    end
    
    Loki --> Grafana[Grafana Dashboard]
    Prometheus --> Grafana
    Tempo --> Grafana
    
    API --> Pino
    API --> PromClient
    API --> OTel
    Workers --> Pino
    Workers --> PromClient
    Workers --> OTel
    
    API --> |Exceptions| Sentry[(Sentry)]
    Workers --> |Exceptions| Sentry
    
    Prometheus --> |Alerts| Alertmanager
    Alertmanager --> |Critical| PagerDuty[PagerDuty / OpsGenie]
    Alertmanager --> |Warning| Slack[Slack]
```

## 2. Структурированное логирование (Structured Logging)

- **Формат:** Исключительно **JSON** в production среде. Никакого простого текста (plain text) — это необходимо для эффективного поиска и фильтрации в агрегаторах логов.
- **Библиотека:** `pino` (Node.js) — выбрана из-за экстремальной скорости и низкого оверхеда.
- **Обязательные поля:** Каждая запись в логе должна содержать:
  - `timestamp`: время события (ISO 8601).
  - `level`: уровень логирования (`error`, `warn`, `info`, `debug`, `trace`).
  - `service`: имя микросервиса/компонента (например, `billing-worker`).
  - `module`: логический модуль платформы (например, `auth`, `orders`).
  - `request_id`: уникальный ID HTTP-запроса.
  - `tenant_id`: ID организации-клиента.
  - `user_id`: ID пользователя (если авторизован).
  - `message`: текстовое описание события.
- **Чувствительные данные (Sensitive Data):** ЗАПРЕЩЕНО логировать пароли, токены (JWT, API Keys) и PII (персональные данные). Используются pino-redact для маскировки полей (например, `req.headers.authorization`).
- **Агрегация:** Логи собираются через Promtail/Vector/FluentBit и отправляются в Grafana Loki (также поддерживается интеграция с Datadog или ELK для Enterprise On-premise).

## 3. Отслеживание ошибок (Error Tracking)

- **Платформа:** Sentry.
- **Покрытие:**
  - Необработанные исключения (Unhandled exceptions / Unhandled promise rejections).
  - HTTP 5xx ошибки (Internal Server Errors).
  - Ошибки выполнения фоновых задач (Job failures в BullMQ).
- **Контекст ошибки:** В Sentry всегда должен передаваться контекст (Tags & Extras): `tenant_id`, `user_id`, `request_id` и хлебные крошки (breadcrumbs) предыдущих действий.
- **Алерты:** Настраиваются оповещения на появление *новых* типов ошибок и на резкие всплески общего уровня ошибок.

## 4. Метрики (Metrics)

- **Фреймворк:** Prometheus-совместимые метрики с использованием библиотеки `prom-client` для Node.js. Эндпоинт `/metrics` закрыт от внешнего доступа и опрашивается Prometheus-сервером.
- **Ключевые метрики:**
  - **HTTP:** `request_duration_ms` (гистограмма), `request_count` (счетчик), `error_rate` (разбивка по 4xx, 5xx).
  - **База данных:** `query_duration_ms` (гистограмма), `connections_active`, `pool_waiting` (состояние пула pg).
  - **Очереди:** `queue_depth` (размер очереди), `job_duration_ms`, `job_failure_rate`.
  - **Кэш (Redis):** `hit_rate`, `miss_rate`, `latency`.
  - **Бизнес-метрики:** `orders_per_hour`, `active_tenants`, `api_calls_per_minute` (разбивка по тенантам).
- **Визуализация:** Дашборды в Grafana с разграничением доступов для команды эксплуатации.

## 5. Распределенная трассировка (Distributed Tracing)

- **Стандарт:** OpenTelemetry (OTel). Это vendor-neutral стандарт для инструментирования.
- **Бэкенд:** Grafana Tempo или Jaeger.
- **Пропагация:** Trace ID передается через заголовки (W3C Trace Context) между всеми внутренними сервисами.
- **Инструментирование:** 
  - База данных: оборачивание драйвера `pg` для трассировки SQL-запросов.
  - Очереди: передача trace ID в metadata BullMQ job'ов.
  - HTTP запросы (входящие/исходящие).
- **Сэмплирование (Sampling):** 
  - `Development`: 100% трассировок сохраняются.
  - `Production`: 10% базовое сэмплирование, но **100%** для запросов, завершившихся с ошибкой (Tail-based sampling).

## 6. Проверки состояния (Health Checks)

Приложения предоставляют стандартные эндпоинты для оркестраторов (Kubernetes / Load Balancers):
- `GET /health` (Liveness): Базовая проверка, что процесс жив (Event loop не заблокирован). Возвращает 200 OK.
- `GET /health/ready` (Readiness): Проверяет соединения с критичными зависимостями (PostgreSQL, Redis). Если БД недоступна, возвращает 503 Service Unavailable, чтобы балансировщик перестал слать трафик.
- `GET /health/live`: Расширенный эндпоинт (только для внутренних сетей), возвращает версию приложения (commit hash), uptime, потребление памяти и ключевые метрики состояния.

## 7. Application Performance Monitoring (APM)

APM инструменты используются для глубокого анализа производительности платформы:
- Отслеживание самых медленных эндпоинтов (Top 95th / 99th percentile latency).
- **N+1 Query Detection:** Автоматическое обнаружение антипаттерна N+1 при запросах к базе данных через анализ логов запросов.
- Мониторинг потребления памяти (Memory leaks) и состояния V8 Garbage Collector.
- Возможность снятия CPU Profiles по требованию (On-demand profiling).

## 8. Мониторинг безопасности (Security Event Monitoring)

Платформа логирует и создает алерты на следующие события аудита (Security Audit):
- Неудачные попытки входа (защита от Brute-force).
- События "Permission denied" (403 Forbidden) для выявления подозрительной активности.
- Нетипичное использование API (спайки трафика от одного тенанта/пользователя).
- Действия системных администраторов (Superadmin actions).
- Ошибки интеграции с внешними системами (может свидетельствовать об утечке ключей).

## 9. Алертинг (Alerting)

Все оповещения делятся на уровни критичности:

- **Critical (P1):** Требует немедленного вмешательства (24/7). 
  - *Триггеры:* Уровень ошибок > 5% за 5 минут; PostgreSQL недоступен; Бэклог очередей (Queue backlog) > 1000 задач.
  - *Каналы:* PagerDuty / OpsGenie (Звонок + SMS дежурному инженеру).
- **Warning (P2/P3):** Требует внимания в рабочее время, но система функционирует.
  - *Триггеры:* Время ответа p95 > 2 секунд; Заполненность дисков > 80%; Потребление RAM контейнерами > 85%.
  - *Каналы:* Выделенный канал в Slack / Microsoft Teams.
