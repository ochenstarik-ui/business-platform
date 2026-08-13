# Механизм маршрутизации вычислительных задач (Compute Job Routing)

<!-- normative:start -->
> **Normative Target Architecture: Required** · **Pilot 1: Deferred**  
> Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».
<!-- normative:end -->

## 1. Введение

Business Platform обрабатывает множество ресурсоемких задач: распознавание текста (OCR), пакетная обработка PDF, аналитика, AI-процессинг. Для оптимизации затрат, производительности и приватности данных используется **Compute Job Routing Engine**. 

Этот движок динамически маршрутизирует задачи (jobs) между доступными исполнителями (Workers):
1.  **Server Workers** (Облачные/on-premise сервера).
2.  **Desktop Runtime Workers** (Локальные машины пользователей).
3.  **External AI Providers** (Внешние API: OpenAI, Google, AWS).

## 2. Архитектура маршрутизации

Каждая задача ставится в глобальную очередь. Маршрутизатор (Router) анализирует тип задачи, требования к приватности, наличие свободных мощностей и Capabilities (возможности) подключенных клиентов.

```mermaid
graph TD
    UI[Client UI / API Request] -->|Создает задачу| Queue(Global Job Queue)
    Queue --> Router{Compute Router}

    Router -->|Требует GPU, высокая срочность| Cloud[Cloud Server Worker]
    Router -->|Приватные данные, доступен локальный ПК, тяжелый OCR| DesktopWorker[Desktop Runtime Worker]
    Router -->|Генерация текста, NLP| External[External AI Provider]

    subgraph "Desktop Client"
        DesktopWorker --> LocalQueue(Local Task Queue)
        LocalQueue --> LocalOCR[Local OCR Engine]
        LocalQueue --> LocalPDF[Local PDF Generator]
    end

    subgraph "Cloud Platform"
        Cloud --> CentralDB[(PostgreSQL)]
    end
```

## 3. Desktop Worker Queue

Одной из уникальных особенностей платформы является использование **Desktop Runtime** в качестве вычислительного узла.
*   Когда приложение запущено на мощном офисном ПК, оно сообщает серверу о своих Capabilities (CPU, RAM, OS).
*   Сервер может делегировать тяжелые задачи (например, парсинг 500-страничного прайс-листа поставщика) на этот ПК вместо того, чтобы грузить облачный сервер.
*   **Безопасность**: Работник получает только те задачи, которые инициированы в рамках его Tenant (организации).

## 4. Критерии маршрутизации (Routing Policies)

Движок принимает решения на основе следующих факторов:
1.  **Data Privacy**: Если документ содержит PII (Personal Identifiable Information), задача настраивается на обязательное локальное выполнение (Desktop Worker).
2.  **Latency / Bandwidth**: Передача 1 ГБ видео для анализа в облако неэффективна. Router поручит Desktop Runtime сделать предварительную нарезку кадров локально.
3.  **Cost**: Использование локальных ресурсов бесплатно по сравнению со стоимостью вычислений в AWS/GCP.
4.  **Hardware Requirements**: Задачи, требующие специфических инструкций (AVX) или GPU, маршрутизируются на узлы с соответствующим тегом (capabilities).

## 5. Жизненный цикл задачи

1.  **Enqueue**: Задача создается в статусе `PENDING`.
2.  **Assign**: Router выбирает оптимальный узел. Если это Desktop, задача уходит через WebSocket/Polling. Статус `ASSIGNED`.
3.  **Process**: Узел выполняет задачу. Обновляет прогресс (Heartbeats). Статус `PROCESSING`.
4.  **Complete**: Результат отправляется на сервер или в Object Storage. Статус `COMPLETED`. (В случае сбоя — `FAILED` -> `RETRY`).
